package services

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"smarthome/models"
	"testing"
)

func TestRemoteStoreMapsUnavailableAndNotFound(t *testing.T) {
	for _, status := range []int{404, 500} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"error":"upstream error"}`))
		}))
		store := NewRemoteSensorStore(server.URL, server.URL)
		_, err := store.GetSensorByID(context.Background(), 1)
		remote, ok := err.(*RemoteError)
		expected := status
		if status == 500 {
			expected = 503
		}
		if !ok || remote.Status != expected {
			t.Fatalf("expected %d, got %v", expected, err)
		}
		server.Close()
	}
}

func TestRemoteStoreMeasurementIsWrittenToTelemetry(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/telemetry/sensors/7/value" || r.Method != "PATCH" {
			t.Errorf("unexpected route: %s %s", r.Method, r.URL.Path)
		}
		var body struct {
			Value  float64 `json:"value"`
			Status string  `json:"status"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if body.Value != 0 || body.Status != "active" {
			t.Errorf("unexpected reading: %+v", body)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	store := NewRemoteSensorStore("http://devices.invalid", server.URL)
	if err := store.UpdateSensorValue(context.Background(), 7, 0, "active"); err != nil {
		t.Fatal(err)
	}
	value := 1.0
	if _, err := store.UpdateSensor(context.Background(), 7, models.SensorUpdate{Value: &value}); err == nil {
		t.Fatal("measurements must not be sent to device metadata API")
	}
}
