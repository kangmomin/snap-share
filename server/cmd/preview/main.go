// preview serves the production static export for local UI development and browser fixtures.
// API requests return 404; production authentication and API routing remain in server/main.go.
package main

import (
	"flag"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"snapshare/server/internal/webfs"
	"time"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:3100", "local listen address")
	dir := flag.String("static", "../out", "Next.js export directory")
	flag.Parse()
	if _, err := os.Stat(filepath.Join(*dir, "index.html")); err != nil {
		log.Fatal("static export missing; run npm run build")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "Static preview has no API", http.StatusNotFound)
	})
	mux.Handle("/", webfs.New(*dir, nil))
	server := &http.Server{Addr: *addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Printf("static preview http://%s", *addr)
	log.Fatal(server.ListenAndServe())
}
