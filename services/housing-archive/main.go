package main

import (
	"context"
	"os"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/app"
)

func main() {
	os.Exit(app.Run(context.Background(), os.Args[1:], archiveDependencies()))
}

func archiveDependencies() app.Dependencies {
	return app.Dependencies{
		NewLive: app.NewLive,
		Delete:  app.NewDelete,
		Status:  app.NewStatus,
		Writer:  os.Stderr,
	}
}
