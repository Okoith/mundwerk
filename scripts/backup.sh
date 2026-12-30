#!/usr/bin/env bash
# Backs up database and images. Works with the app running or stopped.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
backup_tool create
