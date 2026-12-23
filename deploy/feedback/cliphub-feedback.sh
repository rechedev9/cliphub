#!/bin/sh
set -eu
export CLIPHUB_FEEDBACK_DATABASE=/var/lib/cliphub-feedback/feedback.db
exec runuser -u cliphub-feedback -- /opt/cliphub-feedback/cliphub-feedback inbox "$@"
