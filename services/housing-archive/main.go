package main

import (
	"context"
	"os"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/app"
)

func main() {
	os.Exit(app.Run(context.Background(), os.Args[1:], app.Dependencies{
		NewLive: app.NewLive,
		Writer:  os.Stderr,
	}))
}
