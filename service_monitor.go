package main

import (
	"termdock/internal/models"
	"termdock/internal/monitor"
)

// MonitorService exposes Linux server telemetry collection to the frontend.
type MonitorService struct {
	collector *monitor.Collector
}

// GetServerMetrics collects CPU, memory, swap, disk, and network stats for an SSH session.
func (s *MonitorService) GetServerMetrics(sessionID string) (models.ServerMetrics, error) {
	return s.collector.Collect(sessionID)
}
