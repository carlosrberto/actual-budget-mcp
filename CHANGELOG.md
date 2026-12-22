# Changelog

## 0.1.0 (2026-12-22)


### ⚠ BREAKING CHANGES

* Node 22 and 24 are refused at startup. A setup made under another Node must run README step 4 again with Node 26.

### Features

* a container image, smoke-tested against a real actual ([#7](https://github.com/carlosrberto/actual-budget-mcp/issues/7)) ([b0a2feb](https://github.com/carlosrberto/actual-budget-mcp/commit/b0a2feb83234f9d739a331c668c8fc02dfa63c1d))
* **actual:** add the actual adapter and the end-to-end harness ([#2](https://github.com/carlosrberto/actual-budget-mcp/issues/2)) ([1b96154](https://github.com/carlosrberto/actual-budget-mcp/commit/1b96154bb53cfb17d19e05d52906868fe390552b))
* **principals:** a worker process per person, and the principal map ([#5](https://github.com/carlosrberto/actual-budget-mcp/issues/5)) ([58b0890](https://github.com/carlosrberto/actual-budget-mcp/commit/58b08901d11610e7dab23f346dbe23db89ab506b))
* **server:** check the configuration and the budget at start ([#4](https://github.com/carlosrberto/actual-budget-mcp/issues/4)) ([c37ae33](https://github.com/carlosrberto/actual-budget-mcp/commit/c37ae33644a54ef091f3c16d0d5d7a6857e21632))
* **tools:** list_accounts over stdio with the mcp sdk v2 ([#3](https://github.com/carlosrberto/actual-budget-mcp/issues/3)) ([87764f5](https://github.com/carlosrberto/actual-budget-mcp/commit/87764f5d93ce98105942137cc117fa4c1f01fa65))
* **transport:** a health check that asks nothing of a person ([#7](https://github.com/carlosrberto/actual-budget-mcp/issues/7)) ([183ee61](https://github.com/carlosrberto/actual-budget-mcp/commit/183ee61776e593f95470b91ddd1f5c4cc967f85e))
* **transport:** several people over HTTP, each with a token ([#6](https://github.com/carlosrberto/actual-budget-mcp/issues/6)) ([8f7d055](https://github.com/carlosrberto/actual-budget-mcp/commit/8f7d055d36c6e71e9c30ef79df54adb7775cf3bd))


### Bug Fixes

* **actual:** address the phase 1 review ([#2](https://github.com/carlosrberto/actual-budget-mcp/issues/2)) ([f3e306b](https://github.com/carlosrberto/actual-budget-mcp/commit/f3e306b2f2a1932252c2aa45b0f2d3843bd9ef40))
* **actual:** no library write outlives a copy, no library text in the log ([#5](https://github.com/carlosrberto/actual-budget-mcp/issues/5)) ([7b681bb](https://github.com/carlosrberto/actual-budget-mcp/commit/7b681bbd5f1516aac05c4dabceaed45c5e8bb102))
* **deps:** renovate reads the test harness, and leaves .node-version a line ([fa15194](https://github.com/carlosrberto/actual-budget-mcp/commit/fa1519440cff5aafd9779b88bf0dcf7374f29564))
* **principals:** a failed open ends its worker; a fair, bounded line ([#5](https://github.com/carlosrberto/actual-budget-mcp/issues/5)) ([f62390b](https://github.com/carlosrberto/actual-budget-mcp/commit/f62390bc0f86a637c1ed6936e7345366b48ee850))
* **principals:** a line of 20 reads, not 8, for one person ([#6](https://github.com/carlosrberto/actual-budget-mcp/issues/6)) ([d74f33a](https://github.com/carlosrberto/actual-budget-mcp/commit/d74f33a69cb03ca154521a62f168aee46efd7eb7))
* **principals:** a worker per read, a person's reads queued ([#5](https://github.com/carlosrberto/actual-budget-mcp/issues/5)) ([bb8df66](https://github.com/carlosrberto/actual-budget-mcp/commit/bb8df66e6c479569dc41ab7f3f57e52d510dd4c8))
* **server:** address the phase 2 review ([#3](https://github.com/carlosrberto/actual-budget-mcp/issues/3)) ([778605c](https://github.com/carlosrberto/actual-budget-mcp/commit/778605c54ac6cf4baabc61663d50b4a477f3dcd4))
* **server:** address the phase 3 review ([#4](https://github.com/carlosrberto/actual-budget-mcp/issues/4)) ([96e6461](https://github.com/carlosrberto/actual-budget-mcp/commit/96e6461e941f56aedf94c8338131c13675752a16))
* the image holds only what runs, on the node the tests run on ([#7](https://github.com/carlosrberto/actual-budget-mcp/issues/7)) ([64f7066](https://github.com/carlosrberto/actual-budget-mcp/commit/64f7066104db295cdca3e016b3dc6229402833a3))
* **transport:** refusal and late-write tests no longer depend on timing ([#6](https://github.com/carlosrberto/actual-budget-mcp/issues/6)) ([12e0ebd](https://github.com/carlosrberto/actual-budget-mcp/commit/12e0ebd859653ca1aab0658245d030a7ae228b3e))
* **transport:** the phase 5 re-review's nits ([#6](https://github.com/carlosrberto/actual-budget-mcp/issues/6)) ([472ed57](https://github.com/carlosrberto/actual-budget-mcp/commit/472ed5725cb48a437d84eb30e3d1278bfb04c6ba))
* **transport:** the phase 5 review's findings ([#6](https://github.com/carlosrberto/actual-budget-mcp/issues/6)) ([100ecff](https://github.com/carlosrberto/actual-budget-mcp/commit/100ecfff3596e025acb42cf6b1e1de7adeeacc52))


### Build System

* support one Node line, 26 ([f299873](https://github.com/carlosrberto/actual-budget-mcp/commit/f29987336cabb7bbf8e0b7c9fff490b5e77cf0b7))
