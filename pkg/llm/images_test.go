package llm

import (
	"encoding/base64"
	"strings"
	"testing"
)

func TestValidatePreparedImages(t *testing.T) {
	good := Image{MimeType: "image/jpeg", Data: base64.StdEncoding.EncodeToString([]byte("jpeg"))}
	tests := []struct {
		name      string
		images    []Image
		wantError bool
	}{
		{"none", nil, false}, {"one", []Image{good}, false},
		{"four", []Image{good, good, good, good}, false},
		{"too many", []Image{good, good, good, good, good}, true},
		{"wrong MIME", []Image{{MimeType: "image/png", Data: good.Data}}, true},
		{"bad base64", []Image{{MimeType: "image/jpeg", Data: "!"}}, true},
		{"empty", []Image{{MimeType: "image/jpeg"}}, true},
		{"too large", []Image{{MimeType: "image/jpeg", Data: base64.StdEncoding.EncodeToString([]byte(strings.Repeat("a", (8<<20)+1)))}}, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := ValidatePreparedImages(tt.images); (err != nil) != tt.wantError {
				t.Fatalf("error = %v, wantError = %v", err, tt.wantError)
			}
		})
	}
}
