package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"smarthome/db"
	"smarthome/handlers"
	"smarthome/services"

	"github.com/gin-gonic/gin"
)

func main() {
	deviceURL := os.Getenv("DEVICE_SERVICE_URL")
	telemetryURL := os.Getenv("TELEMETRY_SERVICE_URL")
	var store handlers.SensorStore
	if deviceURL != "" {
		store = services.NewRemoteSensorStore(deviceURL, telemetryURL)
		log.Println("Device operations delegated to Device Service")
	} else {
		if telemetryURL != "" {
			log.Fatal("TELEMETRY_SERVICE_URL requires DEVICE_SERVICE_URL")
		}
		dbURL := getEnv("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/smarthome")
		database, err := db.New(dbURL)
		if err != nil {
			log.Fatalf("Unable to connect to database: %v", err)
		}
		defer database.Close()
		store = database
	}

	// Initialize temperature service
	temperatureAPIURL := getEnv("TEMPERATURE_API_URL", "http://temperature-api:8081")
	if telemetryURL != "" {
		temperatureAPIURL = telemetryURL
	}
	temperatureService := services.NewTemperatureService(temperatureAPIURL)
	log.Printf("Temperature service initialized with API URL: %s\n", temperatureAPIURL)

	// Initialize router
	router := gin.Default()

	// Health check endpoint
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status": "ok",
		})
	})

	// API routes
	apiRoutes := router.Group("/api/v1")

	// Register sensor routes
	sensorHandler := handlers.NewSensorHandler(store, temperatureService)
	sensorHandler.StrictTemperature = telemetryURL != ""
	sensorHandler.RegisterRoutes(apiRoutes)
	if telemetryURL != "" {
		apiRoutes.Any("/telemetry/*path", handlers.TelemetryProxy(telemetryURL))
	}

	// Start server
	srv := &http.Server{
		Addr:    getEnv("PORT", ":8080"),
		Handler: router,
	}

	// Start the server in a goroutine
	go func() {
		log.Printf("Server starting on %s\n", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Failed to start server: %v\n", err)
		}
	}()

	// Wait for interrupt signal to gracefully shut down the server
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("Shutting down server...")

	// Create a deadline for server shutdown
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("Server forced to shutdown: %v\n", err)
	}

	log.Println("Server exited properly")
}

// getEnv gets an environment variable or returns a default value
func getEnv(key, defaultValue string) string {
	value := os.Getenv(key)
	if value == "" {
		return defaultValue
	}
	return value
}
