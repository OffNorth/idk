#!/bin/bash
# lot2.sh "<comptes>" "<modes>" [tirages] : journées tirées au sort (mêmes tirages pour tous), 4 à la fois ; prix d'évaluation et d'activation de ../comptes.txt → out/lot2.txt
export TIRAGES=${3:-100}; for a in $1; do read -r _ fee act <<< "$(grep "^$a " ../comptes.txt)"; for m in $2; do echo "$a $m ${fee:-0} ${act:-0}"; done; done | xargs -P 4 -L 1 bash -c 'ACC=$0 MODE=$1 FEE=$([ "$2" = 0 ] || echo $2) ACT=$3 timeout 600 node --max-old-space-size=3000 rejeu.js 2>&1 | tail -1' >> out/lot2.txt
