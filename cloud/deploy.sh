#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
p=${1:?Pass the ID of a new, dedicated, billing-enabled Google Cloud project}
[[ "$p" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ && "$p" != knotted-resource-b4flp ]] || exit 2
region=us-central1
gcloud billing projects describe "$p" --format="value(billingEnabled)" | grep -qi true || { echo "Link billing first"; exit 1; }
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com iam.googleapis.com compute.googleapis.com --project="$p"
number=$(gcloud projects describe "$p" --format='value(projectNumber)')
sa="motion-render@$p.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$sa" --project="$p" >/dev/null 2>&1 || gcloud iam service-accounts create motion-render --project="$p"
gcloud firestore databases describe --database='(default)' --project="$p" >/dev/null 2>&1 || gcloud firestore databases create --database='(default)' --location="$region" --type=firestore-native --project="$p"
gcloud projects add-iam-policy-binding "$p" --member="serviceAccount:$sa" --role=roles/datastore.user --condition=None --quiet >/dev/null
gcloud projects add-iam-policy-binding "$p" --member="serviceAccount:$number-compute@developer.gserviceaccount.com" --role=roles/run.builder --condition=None --quiet >/dev/null
dir=$(mktemp -d)
mkdir -p "$dir/src/lib" "$dir/cloud"
cp cloud/Dockerfile "$dir/"
cp cloud/{package.json,server.mjs,styles.mjs,extract.mjs,limits.mjs,render.mjs,page.js} "$dir/cloud/"
cp -R src/{shared,engine} "$dir/src/"
cp src/lib/imageTools.ts "$dir/src/lib/"
gcloud run deploy motionfly-render --project="$p" --region="$region" --source="$dir" \
  --allow-unauthenticated --service-account="$sa" --set-env-vars="QUOTA_PROJECT=$p" \
  --cpu=2 --memory=4Gi --concurrency=1 --min-instances=0 --max-instances=2 \
  --cpu-throttling --no-cpu-boost --timeout=170s --quiet
url=$(gcloud run services describe motionfly-render --project="$p" --region="$region" --format='value(status.url)')
curl -fsS "$url/health"
echo
echo "VITE_RENDER_URL=$url"
