package mcp

import (
	"context"
	_ "embed"
	"strings"

	"github.com/castlemilk/shorted.com.au/services/shorts/internal/switches"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

// overviewBeforeHTML is the overview as it was drawn before the cards came. It goes, with the rest
// of this file, when the mcp-cards flag does.
//
//go:embed ui/overview_before.html
var overviewBeforeHTML string

// cardsBehindSwitch answers as the server did before the cards while the mcp-cards switch is off:
// no tool names a card, the card is not served, and the overview keeps its old look. What a tool
// answers is the same either way.
//
// It works on the answers rather than on the server, because one server is built once and serves
// every request, and the switch belongs to the request. The SDK hands the same *Tool and *Resource
// to every caller, so what changes here is a copy.
func cardsBehindSwitch(next sdk.MethodHandler) sdk.MethodHandler {
	return func(ctx context.Context, method string, req sdk.Request) (sdk.Result, error) {
		if !switches.Off(ctx, switches.MCPCards) {
			return next(ctx, method, req)
		}
		if read, ok := req.(*sdk.ReadResourceRequest); ok && read.Params != nil && read.Params.URI == cardsAppURI {
			return nil, sdk.ResourceNotFoundError(cardsAppURI)
		}
		result, err := next(ctx, method, req)
		if err != nil {
			return result, err
		}
		switch res := result.(type) {
		case *sdk.ListToolsResult:
			for i, tool := range res.Tools {
				if namesCard(tool.Meta) {
					plain := *tool
					plain.Meta = nil
					res.Tools[i] = &plain
				}
			}
		case *sdk.ListResourcesResult:
			kept := make([]*sdk.Resource, 0, len(res.Resources))
			for _, resource := range res.Resources {
				if resource.URI == cardsAppURI {
					continue
				}
				if before, ok := overviewBefore(resource.URI); ok {
					sized := *resource
					sized.Size = int64(len(before))
					resource = &sized
				}
				kept = append(kept, resource)
			}
			res.Resources = kept
		case *sdk.ReadResourceResult:
			for _, content := range res.Contents {
				if before, ok := overviewBefore(content.URI); ok {
					content.Text = before
				}
			}
		}
		return result, nil
	}
}

func namesCard(meta sdk.Meta) bool {
	ui, _ := meta["ui"].(map[string]any)
	return ui["resourceUri"] == cardsAppURI
}

func overviewBefore(uri string) (string, bool) {
	switch uri {
	case publicAppURI:
		return strings.ReplaceAll(overviewBeforeHTML, "__SHORTED_MODE__", "market"), true
	case adminAppURI:
		return strings.ReplaceAll(overviewBeforeHTML, "__SHORTED_MODE__", "admin"), true
	}
	return "", false
}
