#!/bin/bash
# lot.sh "<comptes>" "<modes>" [PAS] : rejoue chaque compte dans chaque mode, 4 à la fois
export PAS=${3:-42}; for a in $1; do for m in $2; do echo "$a $m"; done; done | xargs -P 4 -L 1 bash -c 'ACC=$0 MODE=$1 timeout 110 node --max-old-space-size=3500 rejeu.js 2>&1 | tail -1' | sort
