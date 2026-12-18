package handlers

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"
)

func TelemetryProxy(baseURL string) gin.HandlerFunc {
	target, err := url.Parse(baseURL)
	if err != nil || target.Host == "" || (target.Scheme != "http" && target.Scheme != "https") {
		panic("Invalid TELEMETRY_SERVICE_URL")
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.ResponseHeaderTimeout = 5 * time.Second
	proxy.Transport = transport
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":"Telemetry service unavailable"}`))
	}
	return func(c *gin.Context) {
		c.Request.URL.Path = "/telemetry" + c.Param("path")
		c.Request.URL.RawPath = ""
		proxy.ServeHTTP(c.Writer, c.Request)
	}
}
