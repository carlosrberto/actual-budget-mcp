# Changelog

## [0.2.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.1.0...v0.2.0) (2026-12-22)


### Features

* **actual:** open a budget for one change ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([3584039](https://github.com/carlosrberto/actual-budget-mcp/commit/3584039979f77b58a9ad408bc4ead8cc99b0b29d))
* **actual:** read categories, payees, budget months and schedules ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([4624ef6](https://github.com/carlosrberto/actual-budget-mcp/commit/4624ef6fd6410a6ea744fef15abe2a8c9056d34d))
* **auth:** the oidc mode, a resource server for any OIDC provider ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([7264135](https://github.com/carlosrberto/actual-budget-mcp/commit/72641359e6dd3be1634b4e06b58cc9144e15f57b))
* **http:** an Origin can be allowed without being a Host ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([e7cf316](https://github.com/carlosrberto/actual-budget-mcp/commit/e7cf316798f7d4327089552927a9bbc03d7f78e5))
* **principals:** who a person is at an identity provider ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([c7ee28f](https://github.com/carlosrberto/actual-budget-mcp/commit/c7ee28f7a42010fb3273d670ea6bf3403ed523c2))
* **tools:** add a transaction, change a category ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([4d19a48](https://github.com/carlosrberto/actual-budget-mcp/commit/4d19a480f459d3fa3374e4a7dbf256b47de7cef2))
* **tools:** budget_months ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([ac1202a](https://github.com/carlosrberto/actual-budget-mcp/commit/ac1202aac8293af7e6e48c4cd1d75a42ef96d146))
* **tools:** category_trend ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([57a5dba](https://github.com/carlosrberto/actual-budget-mcp/commit/57a5dba7c2378a6623bb26dde24c9b867f7ecd12))
* **tools:** get_budget_month ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([0628d51](https://github.com/carlosrberto/actual-budget-mcp/commit/0628d51e9e3d28f1038fd6ad39cf0d8ac5bb01f7))
* **tools:** get_schedules ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([5fb6b26](https://github.com/carlosrberto/actual-budget-mcp/commit/5fb6b26aab4f2fdbfb84f487b8b52554998aca74))
* **tools:** list_categories ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([174229f](https://github.com/carlosrberto/actual-budget-mcp/commit/174229f3dcee7632b2030bd771ebc2b8885ad293))
* **tools:** list_payees ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([801b9dc](https://github.com/carlosrberto/actual-budget-mcp/commit/801b9dc464b744bd77d1bc0ae4ea21ad88d2505c))
* **tools:** net_worth ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([99b910b](https://github.com/carlosrberto/actual-budget-mcp/commit/99b910bf649419c428e646a8afe85733f0a7498f))
* **tools:** search_transactions ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([bcb6af4](https://github.com/carlosrberto/actual-budget-mcp/commit/bcb6af4ee3cb571935e68a4036e0b1aba6373a2a))
* **tools:** spending_summary ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([3487a24](https://github.com/carlosrberto/actual-budget-mcp/commit/3487a24516c2003c55f8cd1bf559126f44004703))
* **tools:** what the read-only tools share ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([e70bb4d](https://github.com/carlosrberto/actual-budget-mcp/commit/e70bb4d41947daf5528e665c5eedeeaa4fc05695))


### Bug Fixes

* **actual:** a failure after sending is unconfirmed ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([4b4000b](https://github.com/carlosrberto/actual-budget-mcp/commit/4b4000b3d609d3d23c0682a6b365fa6a0dbea68a))
* **actual:** a session not handed over is a plain failure ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([87e99af](https://github.com/carlosrberto/actual-budget-mcp/commit/87e99afb5356ddf2286bd1de5d4b4a5e83093e24))
* **actual:** refuse a request key used for something else ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([6e79ea0](https://github.com/carlosrberto/actual-budget-mcp/commit/6e79ea0bcec2549901129e1544c5b6d0715a75b0))
* **auth:** a withdrawn key's token is a 401, whoever else is asking ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([38e576a](https://github.com/carlosrberto/actual-budget-mcp/commit/38e576a2280e8225877a032cec6d77db28eb9607))
* **auth:** an email inside another claim must be verified too ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([8e79beb](https://github.com/carlosrberto/actual-budget-mcp/commit/8e79beb07fc3b5142b0a8642a73ac6264f59add7))
* **auth:** bound the provider's answers, and refuse a sign-in's ID token ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([b7355cd](https://github.com/carlosrberto/actual-budget-mcp/commit/b7355cd0a85ff13cedf15ecb1209773e6f4361dd))
* **http:** a failed check at start doesn't stop the server ([#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8)) ([dd03934](https://github.com/carlosrberto/actual-budget-mcp/commit/dd03934543da07f067c491d392c087cf0493ebe2))
* **tools:** a likely duplicate names the one there is ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([aff5970](https://github.com/carlosrberto/actual-budget-mcp/commit/aff5970273a2c3d747ab235bd8ea75ef824912c6))
* **tools:** a name that several share comes with its id ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([2f48e65](https://github.com/carlosrberto/actual-budget-mcp/commit/2f48e65a11cdbe71494b08915772a95ab18b83ba))
* **tools:** a split counts whole as a duplicate ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([50d9888](https://github.com/carlosrberto/actual-budget-mcp/commit/50d9888216c1fcf84c8bd8dc9d17aab7e681cd68))
* **tools:** an uncategorized deposit doesn't hide spending ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([d790c34](https://github.com/carlosrberto/actual-budget-mcp/commit/d790c34b7984f203cedbb5ba02cb823e577e81eb))
* **tools:** category_trend averages from the category's first transaction ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([2d408a1](https://github.com/carlosrberto/actual-budget-mcp/commit/2d408a157b5547e301eadd5cca5053ff9a95c731))
* **tools:** get_schedules says every payment it leaves out of its totals ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([4631c51](https://github.com/carlosrberto/actual-budget-mcp/commit/4631c519a80203565030db971f0b6f502ec4a3df))
* **tools:** keep the largest answers small enough for a client ([#9](https://github.com/carlosrberto/actual-budget-mcp/issues/9)) ([87fb28b](https://github.com/carlosrberto/actual-budget-mcp/commit/87fb28bf4fcfbae65dff27f32e6f04d83906680e))
* **tools:** log nothing of an id nobody looked up ([#11](https://github.com/carlosrberto/actual-budget-mcp/issues/11)) ([d5be54e](https://github.com/carlosrberto/actual-budget-mcp/commit/d5be54ec925c3b272f79c52c44223c0131219824))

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
