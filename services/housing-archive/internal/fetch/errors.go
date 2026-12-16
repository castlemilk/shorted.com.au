package fetch

import (
	"context"
	"errors"
	"fmt"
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

// NewPublicError constructs a sanitized error. Unknown class text is discarded.
func NewPublicError(class Class) PublicError {
	definition, ok := publicDefinitions[class]
	if !ok {
		class = ClassBodyUnavailable
		definition = publicDefinitions[class]
	}
	return PublicError{
		class:     class,
		retryable: definition.retryable,
		terminal:  definition.terminal,
		category:  definition.category,
	}
}

func (e PublicError) normalized() PublicError {
	return NewPublicError(e.class)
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

func (e *classifiedError) Unwrap() error {
	return e.cause
}

func (e *classifiedError) Public() PublicError {
	return e.public.normalized()
}

// NewError retains a private cause for internal control flow while keeping all
// formatting and subsequent log/status classification sanitized.
func NewError(class Class, cause error) error {
	return &classifiedError{public: NewPublicError(class), cause: cause}
}

// PublicErrorOf reduces an arbitrarily wrapped driver, HTTP or filesystem error
// to the closed public contract. Unknown errors never contribute their text.
func PublicErrorOf(err error) PublicError {
	if err == nil {
		return NewPublicError(ClassBodyUnavailable)
	}
	var carrier interface{ Public() PublicError }
	if errors.As(err, &carrier) {
		return carrier.Public().normalized()
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return NewPublicError(ClassTimeout)
	}
	return NewPublicError(ClassBodyUnavailable)
}
