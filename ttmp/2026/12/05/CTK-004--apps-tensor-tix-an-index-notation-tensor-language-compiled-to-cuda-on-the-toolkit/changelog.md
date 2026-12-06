# Changelog

## 2026-12-05

- Initial workspace created
- Toolkit change 08752d5: a rule's `.when` and `.to` receive the matched value
- `apps/tensor`: Tix compiled to CUDA on the toolkit; CUDA byte-identical to the workbench on 120 units; every
  distinct unit (95) run on the GB10 in every launch mode, bit-exact against the f32 evaluator (8,900 case-runs)
