#!/bin/bash
exec node --max-old-space-size=8192 --stack-size=4000 "$@" getChildFormatContext pushStartInstance renderElement pushAttribute
