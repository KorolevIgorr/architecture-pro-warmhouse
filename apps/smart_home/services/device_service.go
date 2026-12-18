package services

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"smarthome/models"
)

type RemoteError struct {
	Status  int
	Message string
}

func (e *RemoteError) Error() string { return e.Message }

// RemoteSensorStore adapts the new services to the existing SensorHandler.
type RemoteSensorStore struct {
	DevicesURL   string
	TelemetryURL string
	Client       *http.Client
}

func NewRemoteSensorStore(devicesURL, telemetryURL string) *RemoteSensorStore {
	return &RemoteSensorStore{strings.TrimRight(devicesURL, "/"), strings.TrimRight(telemetryURL, "/"), &http.Client{Timeout: 5 * time.Second}}
}

func (s *RemoteSensorStore) request(ctx context.Context, method, endpoint string, body, out interface{}) error {
	var data bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&data).Encode(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, &data)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.Client.Do(req)
	if err != nil {
		return &RemoteError{http.StatusServiceUnavailable, "Microservice unavailable"}
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		var detail struct {
			Error  string `json:"error"`
			Detail string `json:"detail"`
		}
		_ = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&detail)
		message := detail.Error
		if message == "" {
			message = detail.Detail
		}
		if message == "" {
			message = http.StatusText(resp.StatusCode)
		}
		status := resp.StatusCode
		if status >= 500 {
			status = http.StatusServiceUnavailable
		}
		if status == http.StatusUnprocessableEntity {
			status = http.StatusBadRequest
		}
		return &RemoteError{status, message}
	}
	if out == nil {
		_, err = io.Copy(io.Discard, resp.Body)
		return err
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return &RemoteError{http.StatusServiceUnavailable, "Invalid device service response"}
	}
	return nil
}

func initialSensor(sensor models.Sensor) models.Sensor {
	sensor.Status = "inactive"
	return sensor
}

func (s *RemoteSensorStore) GetSensors(ctx context.Context) ([]models.Sensor, error) {
	var sensors []models.Sensor
	err := s.request(ctx, http.MethodGet, s.DevicesURL+"/devices", nil, &sensors)
	for i := range sensors {
		sensors[i] = initialSensor(sensors[i])
	}
	return sensors, err
}

func (s *RemoteSensorStore) GetSensorByID(ctx context.Context, id int) (models.Sensor, error) {
	var sensor models.Sensor
	err := s.request(ctx, http.MethodGet, s.DevicesURL+"/devices/"+strconv.Itoa(id), nil, &sensor)
	return initialSensor(sensor), err
}

func (s *RemoteSensorStore) CreateSensor(ctx context.Context, input models.SensorCreate) (models.Sensor, error) {
	body := map[string]interface{}{"name": input.Name, "type": input.Type, "location": input.Location}
	if input.Unit != "" {
		body["unit"] = input.Unit
	}
	var sensor models.Sensor
	err := s.request(ctx, http.MethodPost, s.DevicesURL+"/devices", body, &sensor)
	return initialSensor(sensor), err
}

func (s *RemoteSensorStore) UpdateSensor(ctx context.Context, id int, input models.SensorUpdate) (models.Sensor, error) {
	if input.Value != nil || input.Status != "" {
		return models.Sensor{}, &RemoteError{400, "Use PATCH /api/v1/sensors/:id/value for measurements"}
	}
	body := map[string]interface{}{}
	if input.Name != "" {
		body["name"] = input.Name
	}
	if input.Type != "" {
		body["type"] = input.Type
	}
	if input.Location != "" {
		body["location"] = input.Location
	}
	if input.Unit != "" {
		body["unit"] = input.Unit
	}
	var sensor models.Sensor
	err := s.request(ctx, http.MethodPut, s.DevicesURL+"/devices/"+strconv.Itoa(id), body, &sensor)
	return initialSensor(sensor), err
}

func (s *RemoteSensorStore) DeleteSensor(ctx context.Context, id int) error {
	return s.request(ctx, http.MethodDelete, s.DevicesURL+"/devices/"+strconv.Itoa(id), nil, nil)
}

func (s *RemoteSensorStore) UpdateSensorValue(ctx context.Context, id int, value float64, status string) error {
	if s.TelemetryURL == "" {
		return &RemoteError{503, "Telemetry service is not configured"}
	}
	return s.request(ctx, http.MethodPatch, fmt.Sprintf("%s/telemetry/sensors/%d/value", s.TelemetryURL, id), map[string]interface{}{"value": value, "status": status}, nil)
}
