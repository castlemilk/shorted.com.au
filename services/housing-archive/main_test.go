package main

import "testing"

func TestArchiveDependenciesWireConcreteDelete(t *testing.T) {
	dependencies := archiveDependencies()
	if dependencies.Delete == nil {
		t.Fatal("archive CLI delete dependency is nil")
	}
	if dependencies.NewLive == nil || dependencies.Writer == nil {
		t.Fatal("existing live/writer dependencies were not preserved")
	}
}
