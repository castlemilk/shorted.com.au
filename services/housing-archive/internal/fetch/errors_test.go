package fetch

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestPublicErrorClosedClasses(t *testing.T) {
	classes := []Class{
		ClassBlocked,
		ClassTimeout,
		ClassBodyEmpty,
		ClassBodyUnavailable,
		ClassBodyAmbiguous,
		ClassBodyTooLarge,
		ClassTooManyRedirects,
		ClassIdentityMismatch,
		ClassIdentityAmbiguous,
		ClassMediaDiscoveryUncertain,
		ClassHostRefused,
		ClassDNSRefused,
		ClassHTTPStatus,
		ClassMIMEMismatch,
		ClassMalformedMedia,
		ClassOversize,
		ClassCapExceeded,
		ClassFenced,
		ClassCASCorrupt,
		ClassSQLiteFailure,
		ClassVerificationFailed,
	}
	for _, class := range classes {
		t.Run(string(class), func(t *testing.T) {
			public := NewPublicError(class)
			if public.Class() != class {
				t.Fatalf("class = %s, want %s", public.Class(), class)
			}
			if public.Retryable() && public.Terminal() {
				t.Fatal("an error cannot be both retryable and terminal")
			}
			switch public.Category() {
			case CategoryDetail, CategoryExtraction, CategoryMedia, CategoryStorage, CategoryVerification:
			default:
				t.Fatalf("unknown public category %q", public.Category())
			}
			if got := public.Error(); !strings.Contains(got, "class="+string(class)) {
				t.Fatalf("public error %q does not contain its closed class", got)
			}
		})
	}
}

func TestPublicErrorPolicyBits(t *testing.T) {
	tests := []struct {
		class     Class
		retryable bool
		terminal  bool
		category  Category
	}{
		{class: ClassBlocked, retryable: true, category: CategoryDetail},
		{class: ClassTimeout, retryable: true, category: CategoryDetail},
		{class: ClassBodyTooLarge, terminal: true, category: CategoryDetail},
		{class: ClassIdentityMismatch, terminal: true, category: CategoryExtraction},
		{class: ClassMediaDiscoveryUncertain, terminal: true, category: CategoryExtraction},
		{class: ClassMIMEMismatch, terminal: true, category: CategoryMedia},
		{class: ClassOversize, terminal: true, category: CategoryMedia},
		{class: ClassCapExceeded, terminal: true, category: CategoryStorage},
		{class: ClassFenced, terminal: true, category: CategoryStorage},
		{class: ClassCASCorrupt, terminal: true, category: CategoryStorage},
		{class: ClassSQLiteFailure, retryable: true, category: CategoryStorage},
		{class: ClassVerificationFailed, terminal: true, category: CategoryVerification},
	}
	for _, test := range tests {
		t.Run(string(test.class), func(t *testing.T) {
			public := NewPublicError(test.class)
			if public.Retryable() != test.retryable || public.Terminal() != test.terminal || public.Category() != test.category {
				t.Fatalf(
					"bits = retryable:%t terminal:%t category:%s, want retryable:%t terminal:%t category:%s",
					public.Retryable(), public.Terminal(), public.Category(),
					test.retryable, test.terminal, test.category,
				)
			}
		})
	}
}

func TestPublicErrorOperationCategories(t *testing.T) {
	sharedClasses := []Class{ClassBlocked, ClassTimeout, ClassHostRefused, ClassDNSRefused, ClassHTTPStatus}
	for _, class := range sharedClasses {
		t.Run(string(class), func(t *testing.T) {
			if got := NewPublicError(class).Category(); got != CategoryDetail {
				t.Fatalf("default category = %s, want %s", got, CategoryDetail)
			}
			media := NewPublicErrorForOperation(class, OperationMedia)
			if got := media.Category(); got != CategoryMedia {
				t.Fatalf("media category = %s, want %s", got, CategoryMedia)
			}
			classified := NewErrorForOperation(class, OperationMedia, errors.New("synthetic private cause"))
			if got := PublicErrorOf(classified).Category(); got != CategoryMedia {
				t.Fatalf("classified media category = %s, want %s", got, CategoryMedia)
			}
			reclassified := PublicErrorOfForOperation(NewError(class, errors.New("synthetic private cause")), OperationMedia)
			if got := reclassified.Category(); got != CategoryMedia {
				t.Fatalf("reclassified media category = %s, want %s", got, CategoryMedia)
			}
		})
	}

	mediaTimeout := PublicErrorOfForOperation(context.DeadlineExceeded, OperationMedia)
	if mediaTimeout.Class() != ClassTimeout || mediaTimeout.Category() != CategoryMedia {
		t.Fatalf("media timeout = %v, want timeout/media", mediaTimeout)
	}
	mediaUnknown := PublicErrorOfForOperation(errors.New("synthetic private address"), OperationMedia)
	if mediaUnknown.Class() != ClassBodyUnavailable || mediaUnknown.Category() != CategoryMedia {
		t.Fatalf("unknown media error = %v, want body_unavailable/media", mediaUnknown)
	}
	if got := NewPublicErrorForOperation(ClassCapExceeded, OperationMedia).Category(); got != CategoryStorage {
		t.Fatalf("storage class changed with operation: category = %s", got)
	}
}

func TestPublicErrorRejectsPrivateClassText(t *testing.T) {
	private := "https://synthetic-user:synthetic-password@private.example.invalid/address"
	public := NewPublicError(Class(private))
	if public.Class() != ClassBodyUnavailable {
		t.Fatalf("unknown class = %s, want fail-closed %s", public.Class(), ClassBodyUnavailable)
	}
	if strings.Contains(public.Error(), private) {
		t.Fatalf("unknown class text leaked: %v", public)
	}
}

func TestPublicErrorSanitizesWrappedSecrets(t *testing.T) {
	const (
		address     = "17 Synthetic Secret Street, Testville"
		credentials = "synthetic-user:synthetic-password"
		privateURL  = "https://" + credentials + "@media.example.invalid/private/image"
		webSocket   = "ws://" + credentials + "@127.0.0.1:9222/devtools/browser/synthetic-secret"
	)
	raw := fmt.Errorf("GET %s for %s: driver %s", privateURL, address, webSocket)
	classified := NewError(ClassHostRefused, raw)
	wrapped := fmt.Errorf("wrapped synthetic driver URL %s: %w", webSocket, classified)
	public := PublicErrorOf(wrapped)

	if public.Class() != ClassHostRefused {
		t.Fatalf("class = %s, want %s", public.Class(), ClassHostRefused)
	}
	outputs := []string{
		classified.Error(),
		public.Error(),
		fmt.Sprint(public),
		fmt.Sprintf("%+v", public),
		fmt.Sprintf("class=%s retryable=%t terminal=%t category=%s", public.Class(), public.Retryable(), public.Terminal(), public.Category()),
	}
	safeWrapped := fmt.Errorf("synthetic wrapper: %w", classified)
	for _, format := range []string{"%v", "%+v", "%s", "%q", "%#v"} {
		formatted := fmt.Sprintf(format, classified)
		outputs = append(outputs, formatted, fmt.Sprintf(format, safeWrapped))
		want := public.Error()
		if format == "%q" {
			want = fmt.Sprintf("%q", public.Error())
		}
		if formatted != want {
			t.Errorf("fmt.Sprintf(%q, classified) = %q, want only public fields %q", format, formatted, want)
		}
	}
	for _, output := range outputs {
		for _, secret := range []string{address, credentials, privateURL, webSocket} {
			if strings.Contains(output, secret) {
				t.Fatalf("public output %q contains private string %q", output, secret)
			}
		}
	}
}

func TestPublicErrorSanitizesCancellationAndUnknownErrors(t *testing.T) {
	const private = "synthetic-private-address"
	tests := []struct {
		name string
		err  error
		want Class
	}{
		{name: "deadline", err: fmt.Errorf("%s: %w", private, context.DeadlineExceeded), want: ClassTimeout},
		{name: "cancel", err: fmt.Errorf("%s: %w", private, context.Canceled), want: ClassTimeout},
		{name: "unknown", err: errors.New(private), want: ClassBodyUnavailable},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			public := PublicErrorOf(test.err)
			if public.Class() != test.want {
				t.Fatalf("class = %s, want %s", public.Class(), test.want)
			}
			if strings.Contains(public.Error(), private) {
				t.Fatalf("private text leaked: %v", public)
			}
		})
	}
}

func TestPublicErrorHasNoPrivateFields(t *testing.T) {
	typeOfPublic := reflect.TypeOf(PublicError{})
	if typeOfPublic.NumField() != 4 {
		t.Fatalf("PublicError has %d fields, want only class/retryable/terminal/category", typeOfPublic.NumField())
	}
	for i := 0; i < typeOfPublic.NumField(); i++ {
		field := typeOfPublic.Field(i)
		if field.IsExported() {
			t.Fatalf("PublicError field %s permits unvalidated construction", field.Name)
		}
		switch field.Name {
		case "class", "retryable", "terminal", "category":
		default:
			t.Fatalf("unexpected PublicError field %s", field.Name)
		}
	}
}
