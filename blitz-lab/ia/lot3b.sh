#!/bin/bash
# lot3.sh "<comptes>" "<modes>" [PAS] : vraies années depuis 2015 (un départ tous les PAS jours), 4 à la fois ; frais réels (CFD : COSTK=1 ; futures : .25) → out/lot3.txt
export PAS=${3:-42}; for a in $1; do read -r _ fee act <<< "$(grep "^$a " ../comptes.txt)"; for m in $2; do echo "$a $m ${fee:-540} ${act:-0}"; done; done | xargs -P 4 -L 1 bash -c 'case $0 in gold|ftmo*|the5ers*) export COSTK=1;; esac; ACC=$0 MODE=$1 FEE=$2 ACT=$3 timeout 300 node --max-old-space-size=3000 rejeu.js 2>&1 | tail -1' >> ${OUT:-out/lot3.txt}
