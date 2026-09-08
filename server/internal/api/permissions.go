package api

import "snapshare/server/internal/store"

func requestedPermissions(purpose *string, selection, download *bool, current store.Permissions) (store.Permissions, bool) {
	if purpose != nil {
		if selection != nil || download != nil || (*purpose != "select" && *purpose != "download") {
			return current, false
		}
		current = store.Permissions{AllowSelection: *purpose == "select", AllowDownload: *purpose == "download"}
	}
	if selection != nil {
		current.AllowSelection = *selection
	}
	if download != nil {
		current.AllowDownload = *download
	}
	return current, current.AllowSelection || current.AllowDownload
}
