# Real-material pilot

This directory is for manual entry of the first 10 to 15 reviewed commercial
grades. It contains no real manufacturer, grade, property, certification,
standard, or source claim yet.

## Pilot allocation

Use the 12 neutral planning slots in `pilot-plan.json` across:

- ABS
- PC
- PA66
- POM
- PP

Slot IDs are workflow identifiers, not commercial grades. Selection and
transcription are manual. Do not generate grade names, infer missing values, or
scrape data in bulk.

## Files

- `pilot-plan.json` tracks the family allocation and one of these states:
  `planned`, `entered`, `validation_failed`, `awaiting_review`, `Medium`,
  `High`, or `imported`.
- `pilot-materials.PLACEHOLDER.json` demonstrates the nested structure. It is
  explicitly marked as non-importable and the production importer will reject
  it.
- `CHECKLIST.md` is the per-grade evidence review checklist.
- Create the first reviewed file as `pilot-materials.reviewed.json`; do not
  replace PLACEHOLDER tokens with guesses.

## Safe workflow

1. Confirm the exact manufacturer, commercial grade, and family from an
   identity source.
2. Save each source title and direct HTTP(S) URL.
3. Transcribe each property as a separate measurement with its own unit, test
   standard, test condition, value type, source, and verification decision.
4. Enter certification evidence only when a dedicated official record exists.
5. Run the existing validation gate:

   ```powershell
   npm.cmd run validate:real-material-import -- "<private-intake.json>"
   ```

6. Review the current workflow counts:

   ```powershell
   npm.cmd run pilot:status
   ```

7. Run the production importer without writing:

   ```powershell
   npm.cmd run migrate -- bootstrap --database "<new-private-review.db>"
   npm.cmd run import:real-materials -- --database "<new-private-review.db>" --file "<private-intake.json>" --dry-run --operator "reviewer name" --source "manual pilot"
   ```

8. Have a second person review the dry-run report and cited documents.
9. Import only after the dry-run has zero rejected records:

   ```powershell
   npm.cmd run import:real-materials -- --database "<new-private-review.db>" --file "<private-intake.json>" --operator "reviewer name" --source "manual pilot"
   ```

Keep the returned `importBatchId`. It is required for a scoped rollback. Update
the relevant planning slot only after each workflow transition is confirmed.

## Release review

Keep the review DB, ledger and proof documents outside Git and outside the
Docker context. Ordinary imports remain in `review` until explicitly approved.
Use the [snapshot commands](../../README.md#reviewed-catalog-snapshots) for
a separate local build. Each draft binds the exact input bytes and lists
the identity, every measurement and each certificate. Editing the intake
requires a fresh review. Never copy a test receipt into a real review.

Pages belong to individual claims. Use a positive decimal page in a PDF
link such as `#page=6`. Optional intake strings `sourcePage` and
`sourceVersion` must agree with the review's `page` and `version`.
Different claims can refer to different pages in one registered document.
The original reading, unit and standard remain available alongside their
normalized forms. The document revision and the evidence row version have
separate meanings.

Check every `duplicate_evidence_in_file` warning against the draft's
`duplicates` list. Equivalent spellings require one approval for the group.
Removing or editing a duplicate in the draft invalidates approval. Correct
conflicting metadata in the input and regenerate the draft. All other
warnings still block a populated release.

The offline builder requires a format 2 receipt for new populated builds.
It binds the per-claim public fields and stored evidence rows to the review
digest. Regenerate older snapshots from the original intake and review.
Do not edit a historical database or fill missing page numbers by guessing.
An empty demo requires no receipt. The intake ledger stays at format 1.

1. A material reviewer checks manufacturer, grade, family, region and color
   scope against each original. Check the value type, specimen, units, standard,
   conditions, page and version. Resolve unknowns in the intake. For every
   claim fill in `document` (path inside the review folder), `sha256` (lowercase
   hex), `page` and `version`. Set `approved` only for substantiated claims.
   Record `region`, `colorScope`, `reviewer` and `reviewDate` for each grade.
2. For each grade put the permission proof and digest in `rights.document`
   and `rights.sha256`. Document its exact `scope`. The combined catalog
   requires explicit grants for `internalDatabase`, `publicValues`,
   `publicLinks`, `recommendation` and `printedReport`. Record `granted`,
   `denied` or `pending` separately for `externalAi`, `redistributeOriginal`
   and `commercialUse`. The builder never includes original documents.
   Commercial distribution still requires its own review.
3. The project owner checks the recorded evidence and enters `owner`,
   `decisionDate` and the final `approved` decision. Use ISO YYYY-MM-DD dates.
   The tool checks declarations, document hashes and catalog consistency.
   People must establish reviewer identity, the validity and scope of rights,
   and whether the claims are accurate. A hash alone cannot do that.
4. Build into a new directory. Any rejected row, unresolved warning or
   inconsistent count blocks the batch. Recheck a shared requirement on two
   approved grades in an isolated runtime before separately authorizing
   publication. Preserve the original review and matching input privately.
