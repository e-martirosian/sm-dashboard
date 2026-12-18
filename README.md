# Model Support Matrix

Static dashboard for SGLang Ascend model coverage. This repository contains the GitHub Pages frontend and published data consumed by it.

The SGLang Ascend diffusion model support matrix is available on the [dashboard page](https://e-martirosian.github.io/sm-dashboard/).

The inventory is intentionally empty until the testing service exports real data. No model or test result is fabricated.

## Data layout

```text
data/
├── models.json
└── test-cases/<organization>/<model>/<test-case-id>/
    ├── test-case.json
    └── runs/<run-id>/
        ├── result.json
        ├── stdout.log
        └── stderr.log
```

### Inventory: data/models.json

GitHub Pages does not expose directory listings, so this file is the dashboard's index into test-case files. Include every known model, including untested models.

```json
{
  "generated_at": "2026-12-16T12:00:00Z",
  "models": [
    {
      "organization": "Qwen",
      "name": "Qwen-Image",
      "test_cases": [
        {
          "id": "qwen-image-t2i",
          "task": "Text to Image",
          "path": "test-cases/Qwen/Qwen-Image/qwen-image-t2i/test-case.json"
        }
      ]
    }
  ]
}
```

Each test-case definition retains its existing fields and adds a `runs` navigation array. This is an export/index layer, not a request to redesign the testing service's result format.

```json
{
  "id": "qwen-image-t2i",
  "model": "Qwen-Image",
  "task": "Text to Image",
  "runs": [
    {
      "run_id": "run-001",
      "timestamp": "2026-12-16T12:00:00Z",
      "hardware": "A3",
      "status": "passed",
      "result_path": "test-cases/Qwen/Qwen-Image/qwen-image-t2i/runs/run-001/result.json",
      "stdout_path": "test-cases/Qwen/Qwen-Image/qwen-image-t2i/runs/run-001/stdout.log",
      "stderr_path": "test-cases/Qwen/Qwen-Image/qwen-image-t2i/runs/run-001/stderr.log"
    }
  ]
}
```

All paths are relative to `data/`. Omit paths for files that do not exist. Preserve original test-case and run IDs. No `artifacts/` directory is needed unless a concrete publishing requirement appears.

## Behavior

- Hardware selector defaults to A3; options A2, A3, A5 and All.
- Working, Failing and Untested filters are independent and enabled initially.
- Sort order: Working → Failing → Untested.
- Search by organization or model.
- Model inventory includes untested models.
- Test-case details show configuration, framework support and run history.
- A model is Untested if no test case has results for the selected hardware. Any failing test makes the model Failing; otherwise, if it has results, it is Working.
- The dashboard links to result and log files; it does not parse log contents.

## Local preview

Run `python3 -m http.server 8000` from the repository root and open http://localhost:8000.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys the repository root on pushes to `main`. In Settings → Pages, select **GitHub Actions** as the deployment source.

The testing service should export data to a staging directory. Sync it into `data/` locally, review the diff, then push from a trusted local machine. Do not store personal GitHub credentials on the shared testing server.
