package fetch

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
)

var (
	testPNG  = encodedTestImage("png")
	testJPEG = encodedTestImage("jpeg")
	testGIF  = encodedTestImage("gif")
	testWebP = mustDecodeBase64("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA")
	testPDF  = []byte("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n")
)

func TestMediaMIMEAcceptedFormats(t *testing.T) {
	tests := []struct {
		name         string
		body         []byte
		requestMIME  string
		responseMIME string
		wantMIME     string
		encoding     string
	}{
		{name: "JPEG", body: testJPEG, requestMIME: "IMAGE/JPEG; charset=binary", responseMIME: "image/jpeg", wantMIME: "image/jpeg"},
		{name: "JPEG alias", body: testJPEG, requestMIME: "image/jpg", responseMIME: "image/jpg; charset=binary", wantMIME: "image/jpeg", encoding: "identity"},
		{name: "PNG", body: testPNG, requestMIME: "image/png", responseMIME: "IMAGE/PNG; charset=binary", wantMIME: "image/png"},
		{name: "WebP", body: testWebP, requestMIME: "image/webp", responseMIME: "image/webp", wantMIME: "image/webp"},
		{name: "GIF87 and 89 family", body: testGIF, requestMIME: "image/gif", responseMIME: "image/gif", wantMIME: "image/gif"},
		{name: "PDF", body: testPDF, requestMIME: "application/pdf", responseMIME: "application/pdf; charset=binary", wantMIME: "application/pdf"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var requests atomic.Int32
			rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				requests.Add(1)
				if got := request.Header.Get("Accept"); got != test.wantMIME {
					t.Errorf("Accept = %q, want normalized %q", got, test.wantMIME)
				}
				response := syntheticMediaResponse(request, http.StatusOK, test.responseMIME, test.body)
				if test.encoding != "" {
					response.Header.Set("Content-Encoding", test.encoding)
				}
				return response, nil
			})
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, rt)
			var destination bytes.Buffer
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{
				URL: "https://media.example.invalid/asset", DeclaredMIME: test.requestMIME,
			}, &destination)
			if err != nil {
				t.Fatalf("valid %s rejected: %v", test.name, err)
			}
			if result.Status != http.StatusOK || result.MIME != test.wantMIME || result.ContentEncoding != "identity" {
				t.Fatalf("result = %+v, want status 200 MIME %s identity", result, test.wantMIME)
			}
			if !bytes.Equal(destination.Bytes(), test.body) {
				t.Fatalf("streamed bytes differ from synthetic %s entity", test.name)
			}
			if requests.Load() != 1 {
				t.Fatalf("requests = %d, want exactly one without escalation or rewarm", requests.Load())
			}
		})
	}
}

func TestMediaMIMERejectsDeclarationAndMagicMismatch(t *testing.T) {
	tests := []struct {
		name         string
		body         []byte
		requestMIME  string
		responseMIME string
	}{
		{name: "request and response differ", body: testPNG, requestMIME: "image/png", responseMIME: "image/jpeg"},
		{name: "request and magic differ", body: testPNG, requestMIME: "application/pdf", responseMIME: "application/pdf"},
		{name: "HTML response declaration", body: testPNG, requestMIME: "image/png", responseMIME: "text/html"},
		{name: "unsupported declaration", body: testPNG, requestMIME: "application/octet-stream", responseMIME: "application/octet-stream"},
		{name: "missing request declaration", body: testPNG, responseMIME: "image/png"},
		{name: "missing response declaration", body: testPNG, requestMIME: "image/png"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				return syntheticMediaResponse(request, http.StatusOK, test.responseMIME, test.body), nil
			}))
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{
				URL: "https://media.example.invalid/asset", DeclaredMIME: test.requestMIME,
			}, io.Discard)
			assertPublicClass(t, err, ClassMIMEMismatch)
			if result != (MediaResult{}) {
				t.Fatalf("mismatch result = %+v, want zero", result)
			}
		})
	}
}

func TestMediaMIMERejectsAmbiguousContentType(t *testing.T) {
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
		response.Header.Add("Content-Type", "image/jpeg")
		return response, nil
	}))
	_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
	assertPublicClass(t, err, ClassMIMEMismatch)
}

func TestMediaRejectNon200Status(t *testing.T) {
	for _, status := range []int{http.StatusCreated, http.StatusNoContent, http.StatusMovedPermanently, http.StatusNotFound, http.StatusInternalServerError} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				return syntheticMediaResponse(request, status, "image/png", testPNG), nil
			}))
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
			assertPublicClass(t, err, ClassHTTPStatus)
			if result.Status != status || result.MIME != "image/png" || result.ContentEncoding != "" {
				t.Fatalf("HTTP failure result = %+v, want actual status %d with validated MIME provenance", result, status)
			}
		})
	}
}

func TestMediaRejectHTMLChallengeErrorAndUnknownBodies(t *testing.T) {
	tests := []struct {
		name string
		body []byte
		want Class
	}{
		{name: "HTML", body: []byte("<!doctype html><html><body>not an image</body></html>"), want: ClassMIMEMismatch},
		{name: "browser challenge", body: []byte("<html><title>Just a moment...</title><script>challenge</script></html>"), want: ClassMIMEMismatch},
		{name: "JSON error", body: []byte(`{"error":"access denied"}`), want: ClassMIMEMismatch},
		{name: "plain error", body: []byte("upstream temporarily unavailable"), want: ClassMIMEMismatch},
		{name: "empty", body: nil, want: ClassMalformedMedia},
		{name: "unknown binary", body: []byte{0, 1, 2, 3, 4, 5, 6, 7}, want: ClassMalformedMedia},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var destination bytes.Buffer
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				return syntheticMediaResponse(request, http.StatusOK, "image/png", test.body), nil
			}))
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, &destination)
			assertPublicClass(t, err, test.want)
			if result != (MediaResult{}) {
				t.Fatalf("rejected body result = %+v, want zero", result)
			}
			if destination.Len() != 0 {
				t.Fatalf("unvalidated magic streamed %d bytes", destination.Len())
			}
		})
	}
}

func TestMediaRejectMalformedMedia(t *testing.T) {
	webpWrongLength := bytes.Clone(testWebP)
	webpWrongLength[4]++
	tests := []struct {
		name string
		body []byte
		mime string
	}{
		{name: "truncated JPEG signature", body: bytes.Clone(testJPEG[:2]), mime: "image/jpeg"},
		{name: "JPEG missing EOI", body: bytes.Clone(testJPEG[:len(testJPEG)-2]), mime: "image/jpeg"},
		{name: "truncated PNG signature", body: bytes.Clone(testPNG[:4]), mime: "image/png"},
		{name: "PNG missing IEND", body: bytes.Clone(testPNG[:len(testPNG)-12]), mime: "image/png"},
		{name: "truncated GIF header", body: bytes.Clone(testGIF[:6]), mime: "image/gif"},
		{name: "GIF missing trailer", body: bytes.Clone(testGIF[:len(testGIF)-1]), mime: "image/gif"},
		{name: "truncated WebP header", body: bytes.Clone(testWebP[:12]), mime: "image/webp"},
		{name: "WebP RIFF length disagreement", body: webpWrongLength, mime: "image/webp"},
		{name: "PDF without EOF marker", body: []byte("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"), mime: "application/pdf"},
		{name: "PDF malformed version", body: []byte("%PDF-x\n%%EOF\n"), mime: "application/pdf"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				return syntheticMediaResponse(request, http.StatusOK, test.mime, test.body), nil
			}))
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: test.mime}, io.Discard)
			assertPublicClass(t, err, ClassMalformedMedia)
			if result != (MediaResult{}) {
				t.Fatalf("malformed result = %+v, want zero", result)
			}
		})
	}
}

func TestMediaRejectNonIdentityOrUncertainEncoding(t *testing.T) {
	for _, encoding := range []string{"gzip", "br", "identity, gzip", "", "Identity ; level=1"} {
		t.Run("encoding_"+encoding, func(t *testing.T) {
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
				response.Header["Content-Encoding"] = []string{encoding}
				return response, nil
			}))
			_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
			assertPublicClass(t, err, ClassBodyUnavailable)
		})
	}

	t.Run("multiple identity fields", func(t *testing.T) {
		fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
			response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
			response.Header["Content-Encoding"] = []string{"identity", "identity"}
			return response, nil
		}))
		_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
		assertPublicClass(t, err, ClassBodyUnavailable)
	})

	t.Run("uncertain transparent decompression", func(t *testing.T) {
		fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
			response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
			response.Uncompressed = true
			return response, nil
		}))
		_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
		assertPublicClass(t, err, ClassBodyUnavailable)
	})
}

func TestMediaRejectShortReadsAndReadErrors(t *testing.T) {
	t.Run("short read against Content-Length", func(t *testing.T) {
		fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
			response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG[:64])
			response.ContentLength = int64(len(testPNG))
			return response, nil
		}))
		result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
		assertPublicClass(t, err, ClassBodyUnavailable)
		if result != (MediaResult{}) {
			t.Fatalf("short read result = %+v, want zero", result)
		}
	})

	for _, readErr := range []error{io.ErrUnexpectedEOF, errors.New("synthetic private socket read failure")} {
		t.Run(readErr.Error(), func(t *testing.T) {
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
				response.ContentLength = -1
				response.Body = io.NopCloser(&failingReader{prefix: bytes.Clone(testPNG[:64]), err: readErr})
				return response, nil
			}))
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
			assertPublicClass(t, err, ClassBodyUnavailable)
			if result != (MediaResult{}) {
				t.Fatalf("read error result = %+v, want zero", result)
			}
			if strings.Contains(err.Error(), "private socket") {
				t.Fatalf("private read error leaked: %v", err)
			}
		})
	}
}

func TestMediaRejectOversizeBeforeAndDuringStreaming(t *testing.T) {
	t.Run("declared oversize", func(t *testing.T) {
		var reads atomic.Int32
		fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
			response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
			response.ContentLength = MediaBodyLimit + 1
			response.Body = io.NopCloser(&countingReader{reads: &reads, reader: bytes.NewReader(testPNG)})
			return response, nil
		}))
		result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
		assertPublicClass(t, err, ClassOversize)
		if result != (MediaResult{}) || reads.Load() != 0 {
			t.Fatalf("declared oversize result = %+v reads = %d", result, reads.Load())
		}
	})

	t.Run("unknown length streaming cap", func(t *testing.T) {
		fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
			response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
			response.ContentLength = -1
			response.Body = io.NopCloser(io.MultiReader(bytes.NewReader(testPNG), io.LimitReader(repeatReader('x'), MediaBodyLimit)))
			return response, nil
		}))
		var destination countingWriter
		result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, &destination)
		assertPublicClass(t, err, ClassOversize)
		if result != (MediaResult{}) {
			t.Fatalf("streaming oversize result = %+v, want zero", result)
		}
		if destination.n != MediaBodyLimit+1 {
			t.Fatalf("streamed %d bytes, want one-byte oversize probe %d", destination.n, MediaBodyLimit+1)
		}
	})
}

func TestMediaRejectUncertainTransferEncoding(t *testing.T) {
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
		response.TransferEncoding = []string{"gzip"}
		return response, nil
	}))
	_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
	assertPublicClass(t, err, ClassBodyUnavailable)
}

func TestMediaRejectCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
	}))
	_, err := fetcher.FetchMedia(ctx, MediaRequest{URL: "https://media.example.invalid/asset", DeclaredMIME: "image/png"}, io.Discard)
	assertPublicClass(t, err, ClassTimeout)
}

func syntheticMediaResponse(request *http.Request, status int, mediaType string, body []byte) *http.Response {
	header := make(http.Header)
	if mediaType != "" {
		header.Set("Content-Type", mediaType)
	}
	return &http.Response{
		StatusCode:    status,
		Header:        header,
		Body:          io.NopCloser(bytes.NewReader(bytes.Clone(body))),
		ContentLength: int64(len(body)),
		Request:       request,
	}
}

type countingReader struct {
	reads  *atomic.Int32
	reader io.Reader
}

func (reader *countingReader) Read(buffer []byte) (int, error) {
	reader.reads.Add(1)
	return reader.reader.Read(buffer)
}

func encodedTestImage(format string) []byte {
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	var destination bytes.Buffer
	var err error
	switch format {
	case "png":
		err = png.Encode(&destination, picture)
	case "jpeg":
		err = jpeg.Encode(&destination, picture, &jpeg.Options{Quality: 90})
	case "gif":
		err = gif.Encode(&destination, picture, nil)
	default:
		panic("unknown synthetic image format")
	}
	if err != nil {
		panic(err)
	}
	return destination.Bytes()
}

func mustDecodeBase64(encoded string) []byte {
	decoded, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		panic(err)
	}
	return decoded
}
