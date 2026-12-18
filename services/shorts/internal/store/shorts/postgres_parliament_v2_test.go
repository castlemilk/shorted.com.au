package shorts

import (
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestRegisterTextNotNoisePatterns(t *testing.T) {
	// Mirror the exact regexes embedded in registerTextNotNoiseSQL so we verify
	// OCR noise filtering against real Senate/House register strings.
	nilRe := regexp.MustCompile(`(?i)^[I|l1\s.,;:/-]*NIL[I|l1\s.,;:/-]*$`)
	shortJunkRe := regexp.MustCompile(`^[0-9|lI.,;:/\s*-]{1,2}$`)

	isNoise := func(s string) bool {
		trimmed := strings.TrimSpace(s)
		return trimmed == "" || nilRe.MatchString(trimmed) || shortJunkRe.MatchString(trimmed)
	}

	// Real OCR artifacts observed in scanned Senate register rows.
	for _, junk := range []string{"", " ", "I NIL", "NIL", "nil.", "| NIL |", "1", "|", "I", "12", "-"} {
		assert.True(t, isNoise(junk), "expected %q to be classified as OCR noise", junk)
	}

	// Real register entries must never be filtered out.
	for _, valid := range []string{
		"AMP",
		"CBA",
		"BHP",
		"BCB Coal",
		"Saving",
		"Qantas Chairman's Lounge membership",
		"Return flights from Brisbane to Florida 26/10/2025 - 11/11/2025. Hancock Prospecting Pty Ltd.",
		"Tickets x2 from organisers of event",
	} {
		assert.False(t, isNoise(valid), "expected %q to be preserved", valid)
	}

	assert.Contains(t, registerTextNotNoiseSQL, "btrim(declared_text)")
}
