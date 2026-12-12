#!/bin/bash
cd "$(dirname "$0")"
declare -A P
P[s]='"hip":0.92,"waist":0.90,"bust":0.92,"thigh":0.90,"arm":0.92,"sh":0.97,"belly":0.95'
P[m]='"hip":1,"waist":1,"bust":1,"thigh":1,"arm":1,"sh":1'
P[l]='"hip":1.16,"waist":1.10,"bust":1.14,"thigh":1.16,"arm":1.08,"sh":1.03,"belly":1.10'
P[xl]='"hip":1.26,"waist":1.30,"bust":1.22,"thigh":1.28,"arm":1.17,"sh":1.07,"belly":1.25'
P[2xl]='"hip":1.36,"waist":1.50,"bust":1.32,"thigh":1.40,"arm":1.27,"sh":1.12,"belly":1.40'
mkdir -p render
for sz in s m l xl 2xl; do for v in front back; do
  python make_mannequin.py -- "{\"out\":\"./render/$sz-$v.png\",\"view\":\"$v\",${P[$sz]},\"samples\":80}" 2>&1 | grep -E "Error|ok "
done; done
echo "Done. Save each PNG in render/ as a JPEG next to this script (s-front.jpg, s-back.jpg and so on)."
