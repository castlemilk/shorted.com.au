package fetch

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
	"unicode/utf8"
)

const mediaMagicBytes = 512

// FetchMedia validates the decoded HTTP entity before exposing a successful
// result. Magic is checked from buffered leading bytes; the same bytes are then
// streamed, without compression or browser credentials, through the bounded CAS
// writer. Any failure returns the zero result.
func (fetcher *HTTPMediaFetcher) FetchMedia(ctx context.Context, request MediaRequest, destination io.Writer) (MediaResult, error) {
	if fetcher == nil || fetcher.client == nil || destination == nil {
		return MediaResult{}, NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
	}
	declaredMIME, err := normalizeMediaMIME(request.DeclaredMIME)
	if err != nil {
		return MediaResult{}, NewErrorForOperation(ClassMIMEMismatch, OperationMedia, err)
	}
	requestContext, cancel := context.WithTimeout(ctx, fetcher.readTimeout)
	defer cancel()
	httpRequest, err := http.NewRequestWithContext(requestContext, http.MethodGet, request.URL, nil)
	if err != nil {
		return MediaResult{}, PublicErrorOfForOperation(NewErrorForOperation(ClassHostRefused, OperationMedia, err), OperationMedia)
	}
	httpRequest.Header.Set("Accept", declaredMIME)
	httpRequest.Header.Set("Accept-Encoding", "identity")
	// Suppress net/http's default User-Agent rather than imitating a browser.
	httpRequest.Header["User-Agent"] = []string{""}
	if request.Referer != "" {
		httpRequest.Header.Set("Referer", request.Referer)
	}

	response, err := fetcher.client.Do(httpRequest)
	if err != nil {
		if response != nil && response.Body != nil {
			_ = response.Body.Close()
		}
		return MediaResult{}, mediaFetchError(requestContext, err)
	}
	if response == nil || response.Body == nil {
		return MediaResult{}, NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		result := MediaResult{Status: response.StatusCode}
		// Preserve the actual status so the runner can classify an exact-target
		// 404. MIME is included only when it is one unambiguous, supported value;
		// the error remains the closed HTTP_STATUS class and the body is unread.
		if values := response.Header.Values("Content-Type"); len(values) == 1 {
			if normalized, err := normalizeMediaMIME(values[0]); err == nil {
				result.MIME = normalized
			}
		}
		return result, NewPublicErrorForOperation(ClassHTTPStatus, OperationMedia)
	}
	if err := validateIdentityEntity(response); err != nil {
		return MediaResult{}, err
	}
	if response.ContentLength > MediaBodyLimit {
		return MediaResult{}, NewPublicErrorForOperation(ClassOversize, OperationMedia)
	}
	if response.ContentLength < -1 {
		return MediaResult{}, NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
	}
	responseMIME, err := responseMediaMIME(response.Header)
	if err != nil || responseMIME != declaredMIME {
		return MediaResult{}, NewErrorForOperation(ClassMIMEMismatch, OperationMedia, err)
	}

	buffered := bufio.NewReaderSize(response.Body, mediaMagicBytes)
	prefix, err := buffered.Peek(mediaMagicBytes)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, bufio.ErrBufferFull) {
		return MediaResult{}, mediaFetchError(requestContext, err)
	}
	if len(prefix) == 0 {
		return MediaResult{}, NewPublicErrorForOperation(ClassMalformedMedia, OperationMedia)
	}
	detectedMIME, ok := detectMediaMagic(prefix)
	if !ok {
		if nonMediaMagic(prefix) {
			return MediaResult{}, NewPublicErrorForOperation(ClassMIMEMismatch, OperationMedia)
		}
		return MediaResult{}, NewPublicErrorForOperation(ClassMalformedMedia, OperationMedia)
	}
	if detectedMIME != declaredMIME {
		return MediaResult{}, NewPublicErrorForOperation(ClassMIMEMismatch, OperationMedia)
	}

	tail := &mediaTailWriter{destination: destination}
	written, err := copyBoundedMediaEntity(requestContext, response.Body, buffered, tail)
	if err != nil {
		return MediaResult{}, err
	}
	if response.ContentLength >= 0 && written != response.ContentLength {
		return MediaResult{}, NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
	}
	if !completeMediaEntity(declaredMIME, written, prefix, tail.bytes()) {
		return MediaResult{}, NewPublicErrorForOperation(ClassMalformedMedia, OperationMedia)
	}
	return MediaResult{Status: http.StatusOK, MIME: declaredMIME, ContentEncoding: "identity"}, nil
}

func mediaFetchError(ctx context.Context, err error) error {
	if ctxErr := ctx.Err(); ctxErr != nil {
		return NewErrorForOperation(ClassTimeout, OperationMedia, ctxErr)
	}
	return PublicErrorOfForOperation(err, OperationMedia)
}

func normalizeMediaMIME(raw string) (string, error) {
	if raw == "" {
		return "", errors.New("media MIME is required")
	}
	mediaType, _, err := mime.ParseMediaType(raw)
	if err != nil {
		return "", err
	}
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	if mediaType == "image/jpg" {
		mediaType = "image/jpeg"
	}
	switch mediaType {
	case "image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf":
		return mediaType, nil
	default:
		return "", errors.New("unsupported media MIME")
	}
}

func responseMediaMIME(header http.Header) (string, error) {
	values := header.Values("Content-Type")
	if len(values) != 1 {
		return "", errors.New("one response Content-Type is required")
	}
	return normalizeMediaMIME(values[0])
}

func validateIdentityEntity(response *http.Response) error {
	if response.Uncompressed {
		return NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
	}
	if encodings := response.Header.Values("Content-Encoding"); len(encodings) != 0 {
		if len(encodings) != 1 || !strings.EqualFold(strings.TrimSpace(encodings[0]), "identity") {
			return NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
		}
	}
	if len(response.TransferEncoding) != 0 {
		if len(response.TransferEncoding) != 1 || !strings.EqualFold(response.TransferEncoding[0], "chunked") {
			return NewPublicErrorForOperation(ClassBodyUnavailable, OperationMedia)
		}
	}
	return nil
}

func detectMediaMagic(prefix []byte) (string, bool) {
	switch {
	case bytes.HasPrefix(prefix, []byte{0xff, 0xd8, 0xff}):
		if len(prefix) < 4 {
			return "", false
		}
		return "image/jpeg", true
	case bytes.HasPrefix(prefix, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}):
		if len(prefix) < 24 || binary.BigEndian.Uint32(prefix[8:12]) != 13 ||
			!bytes.Equal(prefix[12:16], []byte("IHDR")) ||
			binary.BigEndian.Uint32(prefix[16:20]) == 0 || binary.BigEndian.Uint32(prefix[20:24]) == 0 {
			return "", false
		}
		return "image/png", true
	case bytes.HasPrefix(prefix, []byte("GIF87a")) || bytes.HasPrefix(prefix, []byte("GIF89a")):
		if len(prefix) < 13 || binary.LittleEndian.Uint16(prefix[6:8]) == 0 || binary.LittleEndian.Uint16(prefix[8:10]) == 0 {
			return "", false
		}
		return "image/gif", true
	case len(prefix) >= 4 && bytes.HasPrefix(prefix, []byte("%PDF")):
		if len(prefix) < 8 || !bytes.HasPrefix(prefix, []byte("%PDF-")) ||
			(prefix[5] != '1' && prefix[5] != '2') || prefix[6] != '.' || prefix[7] < '0' || prefix[7] > '9' {
			return "", false
		}
		return "application/pdf", true
	case len(prefix) >= 4 && bytes.HasPrefix(prefix, []byte("RIFF")):
		if len(prefix) < 20 || !bytes.Equal(prefix[8:12], []byte("WEBP")) ||
			(!bytes.Equal(prefix[12:16], []byte("VP8 ")) && !bytes.Equal(prefix[12:16], []byte("VP8L")) && !bytes.Equal(prefix[12:16], []byte("VP8X"))) {
			return "", false
		}
		return "image/webp", true
	default:
		return "", false
	}
}

func nonMediaMagic(prefix []byte) bool {
	if !utf8.Valid(prefix) {
		return false
	}
	detected, _, err := mime.ParseMediaType(http.DetectContentType(prefix))
	if err != nil {
		return false
	}
	return detected == "text/html" || strings.HasPrefix(detected, "text/") || detected == "application/json" || detected == "application/xml"
}

func copyBoundedMediaEntity(ctx context.Context, body io.ReadCloser, buffered io.Reader, destination io.Writer) (int64, error) {
	finished := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = body.Close()
		case <-finished:
		}
	}()
	defer close(finished)
	reader := &contextReader{ctx: ctx, reader: buffered}
	written, err := io.Copy(destination, io.LimitReader(reader, MediaBodyLimit+1))
	if ctx.Err() != nil {
		return 0, NewErrorForOperation(ClassTimeout, OperationMedia, ctx.Err())
	}
	if err != nil {
		return 0, PublicErrorOfForOperation(err, OperationMedia)
	}
	if written > MediaBodyLimit {
		return 0, NewPublicErrorForOperation(ClassOversize, OperationMedia)
	}
	return written, nil
}

type mediaTailWriter struct {
	destination io.Writer
	tail        []byte
}

func (writer *mediaTailWriter) Write(contents []byte) (int, error) {
	written, err := writer.destination.Write(contents)
	if written > 0 {
		writer.tail = append(writer.tail, contents[:written]...)
		if len(writer.tail) > mediaMagicBytes*2 {
			copy(writer.tail, writer.tail[len(writer.tail)-mediaMagicBytes*2:])
			writer.tail = writer.tail[:mediaMagicBytes*2]
		}
	}
	return written, err
}

func (writer *mediaTailWriter) bytes() []byte {
	return writer.tail
}

func completeMediaEntity(mediaType string, size int64, prefix, tail []byte) bool {
	if size <= 0 {
		return false
	}
	switch mediaType {
	case "image/jpeg":
		return size >= 4 && len(tail) >= 2 && bytes.HasSuffix(tail, []byte{0xff, 0xd9})
	case "image/png":
		return size >= 33 && len(tail) >= 12 && bytes.HasSuffix(tail, []byte{0, 0, 0, 0, 'I', 'E', 'N', 'D', 0xae, 0x42, 0x60, 0x82})
	case "image/gif":
		return size >= 14 && len(tail) >= 1 && tail[len(tail)-1] == 0x3b
	case "image/webp":
		return len(prefix) >= 20 && size >= 20 && uint64(binary.LittleEndian.Uint32(prefix[4:8]))+8 == uint64(size)
	case "application/pdf":
		trimmed := bytes.TrimSpace(tail)
		return len(trimmed) >= 5 && bytes.HasSuffix(trimmed, []byte("%%EOF"))
	default:
		return false
	}
}
