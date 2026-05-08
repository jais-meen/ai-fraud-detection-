# Truth Shield Campus

Truth Shield Campus verifies campus evidence such as marksheets, certificates, IDs, payment screenshots, URLs, and text claims.

## What was strengthened

The old verification flow depended mostly on the AI model's visual judgment, so genuine academic documents could stay around a 70% trust score even when the visible fields were correct.

The backend now uses a stronger three-layer flow:

1. AI forensic extraction: reads the uploaded evidence and extracts fields such as student name, roll number, certificate number, marks obtained, total marks, board/university, institution, issue date, and exam year.
2. Live Google verification: searches Google Programmable Search for the extracted certificate/claim details.
3. Official record matching: optionally compares the extracted fields with a live Google Sheet CSV that you control, then recalibrates the final trust score.

If a certificate or marksheet has no tampering signs and its fields match live/official records, the score is boosted into a higher verified range instead of being capped near 70%.

## Required Supabase secrets

The existing app still needs:

```bash
LOVABLE_API_KEY=your_lovable_ai_key
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

To enable live Google search:

```bash
GOOGLE_API_KEY=your_google_api_key
GOOGLE_CSE_ID=your_programmable_search_engine_id
```

To enable exact official matching through a published Google Sheet:

```bash
OFFICIAL_RECORDS_CSV_URL=https://docs.google.com/spreadsheets/d/e/<sheet-id>/pub?output=csv
```

## Google Sheet format

Use headers like these:

```csv
certificate_number,roll_number,student_name,marks_obtained,total_marks,exam_year,board_or_university,institution
CERT-001,12345,Rahul Kumar,12,12,2024,CBSE,ABC Senior Secondary School
```

Publish the sheet as CSV and put the published CSV link in `OFFICIAL_RECORDS_CSV_URL`.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite, usually `http://localhost:5173`.

## Fix for "Edge Function not working"

The website now calls the Supabase Edge Function first. If `verify-evidence` is not deployed or one of its secrets is missing, the app automatically runs a local browser fallback, shows a verdict, and saves that verdict back to the case.

For full AI/vision verification, deploy the function and set the required secrets:

```bash
supabase functions deploy verify-evidence
supabase secrets set LOVABLE_API_KEY=your_lovable_ai_key
supabase secrets set SUPABASE_URL=your_supabase_url
supabase secrets set SUPABASE_ANON_KEY=your_supabase_anon_key
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

Optional live checks:

```bash
supabase secrets set GOOGLE_API_KEY=your_google_api_key
supabase secrets set GOOGLE_CSE_ID=your_programmable_search_engine_id
supabase secrets set OFFICIAL_RECORDS_CSV_URL="https://docs.google.com/spreadsheets/d/e/<sheet-id>/pub?output=csv"
```

## Build

```bash
npm run build
```
