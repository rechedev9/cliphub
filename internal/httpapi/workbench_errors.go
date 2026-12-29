package httpapi

import (
	"errors"
	"net/http"

	"github.com/rechedev9/cliphub/internal/job"
)

func (h *Handlers) renderWorkbenchJobViewError(w http.ResponseWriter, err error) {
	var clientErr *workbenchClientError
	if errors.As(err, &clientErr) {
		writeError(w, http.StatusBadRequest, clientErr.Error())
		return
	}
	if errors.Is(err, job.ErrNotFound) {
		writeError(w, http.StatusNotFound, "job not found")
		return
	}
	internalError(w, "load workbench job view", err)
}
