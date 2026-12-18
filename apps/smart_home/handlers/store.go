package handlers

import (
	"context"
	"errors"
	"github.com/gin-gonic/gin"
	"smarthome/models"
	"smarthome/services"
)

type SensorStore interface {
	GetSensors(context.Context) ([]models.Sensor, error)
	GetSensorByID(context.Context, int) (models.Sensor, error)
	CreateSensor(context.Context, models.SensorCreate) (models.Sensor, error)
	UpdateSensor(context.Context, int, models.SensorUpdate) (models.Sensor, error)
	DeleteSensor(context.Context, int) error
	UpdateSensorValue(context.Context, int, float64, string) error
}

func storeError(c *gin.Context, err error, fallbackStatus int) {
	var remote *services.RemoteError
	if errors.As(err, &remote) {
		c.JSON(remote.Status, gin.H{"error": remote.Message})
		return
	}
	c.JSON(fallbackStatus, gin.H{"error": err.Error()})
}
