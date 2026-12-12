#!/bin/bash
exec node --max-old-space-size=8192 --stack-size=4000 "$@" pushStartGenericElement pushStyleAttribute pushAttribute exports.createElement Row getChildFormatContext
