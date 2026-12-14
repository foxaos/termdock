package main

import (
	"termdock/internal/docker"
	"termdock/internal/models"
)

// DockerService exposes remote Docker container and image management to the frontend.
type DockerService struct {
	collector *docker.Collector
}

// GetDockerOverview returns Docker version, containers with live stats, and images.
func (s *DockerService) GetDockerOverview(sessionID string) (models.DockerOverview, error) {
	return s.collector.GetOverview(sessionID)
}

// ContainerAction runs start/stop/restart/pause/unpause/remove on a container.
func (s *DockerService) ContainerAction(sessionID, containerID, action string) (string, error) {
	return s.collector.ContainerAction(sessionID, containerID, action)
}

// GetContainerLogs fetches recent container logs.
func (s *DockerService) GetContainerLogs(sessionID, containerID string, tail int) (string, error) {
	return s.collector.GetContainerLogs(sessionID, containerID, tail)
}
