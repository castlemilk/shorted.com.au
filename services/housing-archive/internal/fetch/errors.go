package fetch

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
)

// Class is the closed set of failures suitable for logs and status output.
type Class string

const (
	ClassBlocked                 Class = "blocked"
	ClassTimeout                 Class = "timeout"
	ClassBodyEmpty               Class = "body_empty"
	ClassBodyUnavailable         Class = "body_unavailable"
	ClassBodyAmbiguous           Class = "body_ambiguous"
	ClassBodyTooLarge            Class = "body_too_large"
	ClassTooManyRedirects        Class = "too_many_redirects"
	ClassIdentityMismatch        Class = "identity_mismatch"
	ClassIdentityAmbiguous       Class = "identity_ambiguous"
	ClassMediaDiscoveryUncertain Class = "media_discovery_uncertain"
	ClassHostRefused             Class = "host_refused"
	ClassDNSRefused              Class = "dns_refused"
	ClassHTTPStatus              Class = "http_status"
	ClassMIMEMismatch            Class = "mime_mismatch"
	ClassMalformedMedia          Class = "malformed_media"
	ClassOversize                Class = "oversize"
	ClassCapExceeded             Class = "cap_exceeded"
	ClassFenced                  Class = "fenced"
	ClassCASCorrupt              Class = "cas_corrupt"
	ClassSQLiteFailure           Class = "sqlite_failure"
	ClassVerificationFailed      Class = "verification_failed"
)

// Category groups closed classes without revealing request or driver details.
type Category string

const (
	CategoryDetail       Category = "detail"
	CategoryExtraction   Category = "extraction"
	CategoryMedia        Category = "media"
	CategoryStorage      Category = "storage"
	CategoryVerification Category = "verification"
)

// Operation explicitly distinguishes shared transport failures. It is derived
// from the calling adapter, never inferred from private error text.
type Operation string

const (
	OperationDetail Operation = "detail"
	OperationMedia  Operation = "media"
)

type publicDefinition struct {
	retryable bool
	terminal  bool
	category  Category
}

var publicDefinitions = map[Class]publicDefinition{
	ClassBlocked:                 {retryable: true, category: CategoryDetail},
	ClassTimeout:                 {retryable: true, category: CategoryDetail},
	ClassBodyEmpty:               {retryable: true, category: CategoryDetail},
	ClassBodyUnavailable:         {retryable: true, category: CategoryDetail},
	ClassBodyAmbiguous:           {retryable: true, category: CategoryDetail},
	ClassBodyTooLarge:            {terminal: true, category: CategoryDetail},
	ClassTooManyRedirects:        {retryable: true, category: CategoryDetail},
	ClassIdentityMismatch:        {terminal: true, category: CategoryExtraction},
	ClassIdentityAmbiguous:       {terminal: true, category: CategoryExtraction},
	ClassMediaDiscoveryUncertain: {terminal: true, category: CategoryExtraction},
	ClassHostRefused:             {retryable: true, category: CategoryDetail},
	ClassDNSRefused:              {retryable: true, category: CategoryDetail},
	ClassHTTPStatus:              {retryable: true, category: CategoryDetail},
	ClassMIMEMismatch:            {terminal: true, category: CategoryMedia},
	ClassMalformedMedia:          {terminal: true, category: CategoryMedia},
	ClassOversize:                {terminal: true, category: CategoryMedia},
	ClassCapExceeded:             {terminal: true, category: CategoryStorage},
	ClassFenced:                  {terminal: true, category: CategoryStorage},
	ClassCASCorrupt:              {terminal: true, category: CategoryStorage},
	ClassSQLiteFailure:           {retryable: true, category: CategoryStorage},
	ClassVerificationFailed:      {terminal: true, category: CategoryVerification},
}

// PublicError deliberately has no exported fields or private cause. Its zero
// value and unknown classes normalize to a closed, retryable body failure.
type PublicError struct {
	class     Class
	retryable bool
	terminal  bool
	category  Category
}

// NewPublicError constructs a sanitized detail error for compatibility with
// existing callers. Unknown class text is discarded.
func NewPublicError(class Class) PublicError {
	return NewPublicErrorForOperation(class, OperationDetail)
}

// NewPublicErrorForOperation assigns shared transport classes to the calling
// operation. Storage, extraction and verification categories remain intrinsic.
func NewPublicErrorForOperation(class Class, operation Operation) PublicError {
	definition, ok := publicDefinitions[class]
	if !ok {
		class = ClassBodyUnavailable
		definition = publicDefinitions[class]
	}
	if operation == OperationMedia && definition.category == CategoryDetail {
		definition.category = CategoryMedia
	}
	return PublicError{
		class:     class,
		retryable: definition.retryable,
		terminal:  definition.terminal,
		category:  definition.category,
	}
}

func (e PublicError) normalized() PublicError {
	normalized := NewPublicError(e.class)
	if e.category == CategoryMedia && normalized.category == CategoryDetail {
		normalized.category = CategoryMedia
	}
	return normalized
}

func (e PublicError) Class() Class {
	return e.normalized().class
}

func (e PublicError) Retryable() bool {
	return e.normalized().retryable
}

func (e PublicError) Terminal() bool {
	return e.normalized().terminal
}

func (e PublicError) Category() Category {
	return e.normalized().category
}

func (e PublicError) Public() PublicError {
	return e.normalized()
}

func (e PublicError) Error() string {
	e = e.normalized()
	return fmt.Sprintf("class=%s retryable=%t terminal=%t category=%s", e.class, e.retryable, e.terminal, e.category)
}

type classifiedError struct {
	public PublicError
	cause  error
}

func (e *classifiedError) Error() string {
	return e.public.Error()
}

// GoString keeps Go-syntax formatting on the closed public contract.
func (e *classifiedError) GoString() string {
	return e.public.Error()
}

// Format prevents every fmt verb, including %#v, from inspecting the private
// cause. Formatting flags may change presentation, never the exposed data.
func (e *classifiedError) Format(state fmt.State, verb rune) {
	formatted := e.public.Error()
	if verb == 'q' {
		formatted = strconv.Quote(formatted)
	}
	_, _ = io.WriteString(state, formatted)
}

func (e *classifiedError) Unwrap() error {
	return e.cause
}

func (e *classifiedError) Public() PublicError {
	return e.public.normalized()
}

// NewError retains a private cause for internal control flow while keeping all
// formatting and subsequent log/status classification sanitized.
func NewError(class Class, cause error) error {
	return NewErrorForOperation(class, OperationDetail, cause)
}

// NewErrorForOperation is the operation-aware form of NewError.
func NewErrorForOperation(class Class, operation Operation, cause error) error {
	return &classifiedError{public: NewPublicErrorForOperation(class, operation), cause: cause}
}

// PublicErrorOf reduces an arbitrarily wrapped driver, HTTP or filesystem error
// to the closed public contract. Unknown errors never contribute their text.
func PublicErrorOf(err error) PublicError {
	return PublicErrorOfForOperation(err, OperationDetail)
}

// PublicErrorOfForOperation classifies shared transport errors using the
// explicit calling operation while preserving an existing public category.
func PublicErrorOfForOperation(err error, operation Operation) PublicError {
	if err == nil {
		return NewPublicErrorForOperation(ClassBodyUnavailable, operation)
	}
	var carrier interface{ Public() PublicError }
	if errors.As(err, &carrier) {
		public := carrier.Public().normalized()
		if operation == OperationMedia && public.category == CategoryDetail {
			return NewPublicErrorForOperation(public.class, operation)
		}
		return public
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return NewPublicErrorForOperation(ClassTimeout, operation)
	}
	return NewPublicErrorForOperation(ClassBodyUnavailable, operation)
}
