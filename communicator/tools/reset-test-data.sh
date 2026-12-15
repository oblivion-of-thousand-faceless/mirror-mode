#!/bin/zsh
# Wipes chat history, journal rows, coach day memory and uploaded files in ~/MirrorMode.
# Keeps coaches, their CLAUDE.md, shared files, config and the speech model.
# Run with the communicator stopped or idle.
set -eu
H=${MIRROR_HOME:-$HOME/MirrorMode}
sqlite3 "$H/data/communicator.sqlite" "DELETE FROM messages; DELETE FROM sessions; DELETE FROM sqlite_sequence WHERE name='messages';"
sqlite3 "$H/data/mirror.sqlite" "DELETE FROM meals; DELETE FROM sets; DELETE FROM workouts; DELETE FROM weights; DELETE FROM diary; DELETE FROM health_daily; DELETE FROM body_estimates;"
rm -rf "$H"/inbox/* "$H"/outbox/*
find "$H/coaches" -path '*/memory/*' -type f -delete
echo "reset done: $H (demo rows included)"
