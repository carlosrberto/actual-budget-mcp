# Changelog

## [0.7.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.6.0...v0.7.0) (2026-12-26)


### Features

* **tools:** see where an account stands, and reconcile it ([#29](https://github.com/carlosrberto/actual-budget-mcp/issues/29)) ([0b05d5e](https://github.com/carlosrberto/actual-budget-mcp/commit/0b05d5e8ae4dd19dab8fd4ec47a137e7de60343e))


### Bug Fixes

* **tools:** take the bank's balance from the person alone ([#29](https://github.com/carlosrberto/actual-budget-mcp/issues/29)) ([d75a2c5](https://github.com/carlosrberto/actual-budget-mcp/commit/d75a2c5a4c0c2c4bbbab6112c532be4e83eb8c39))

## [0.6.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.5.0...v0.6.0) (2026-12-26)


### Features

* make the server an npm package ([cec776d](https://github.com/carlosrberto/actual-budget-mcp/commit/cec776d7bbdee5abc740ea5831717e2cc7e06755))
* **tools:** mark several transactions cleared or uncleared ([#28](https://github.com/carlosrberto/actual-budget-mcp/issues/28)) ([ea204e8](https://github.com/carlosrberto/actual-budget-mcp/commit/ea204e8d6c19b6732ef1caa5c64f00def0f9796f))


### Bug Fixes

* tell npx users what to do about a wrong Node ([4bee026](https://github.com/carlosrberto/actual-budget-mcp/commit/4bee0262cc2e670312573e17c15239c2902d4ccb))
* **tools:** give a split's own amount, and ask for it by name ([#28](https://github.com/carlosrberto/actual-budget-mcp/issues/28)) ([5bb9966](https://github.com/carlosrberto/actual-budget-mcp/commit/5bb9966646d3a5f3e0249489d700aa2e7de8f502))
* **tools:** say to show a split's other amount to the person ([#28](https://github.com/carlosrberto/actual-budget-mcp/issues/28)) ([acc6fb8](https://github.com/carlosrberto/actual-budget-mcp/commit/acc6fb87c5570d1da40bf1fbc0397806c84c29d1))

## [0.5.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.4.1...v0.5.0) (2026-12-24)


### Features

* **enrollment:** group connection details by client, values from files ([1241d05](https://github.com/carlosrberto/actual-budget-mcp/commit/1241d056c38a8484fab74c2b5df0fdaa273b907d))


### Bug Fixes

* **enrollment:** hold connection details to one line, refuse own secrets ([8c3bd2f](https://github.com/carlosrberto/actual-budget-mcp/commit/8c3bd2fdd5740368e1f93b0b316811133d667a0b))

## [0.4.1](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.4.0...v0.4.1) (2026-12-23)


### Bug Fixes

* **enrollment:** name the write switch on the People page ([19b6b4b](https://github.com/carlosrberto/actual-budget-mcp/commit/19b6b4b330ace23bd1d4c623dcc595effce19b0a))
* **enrollment:** say the page's messages in plain English ([9e276a0](https://github.com/carlosrberto/actual-budget-mcp/commit/9e276a09fa9b749078f1fde765d956b493060b4b))

## [0.4.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.3.0...v0.4.0) (2026-12-23)


### Features

* **enrollment:** give the page a design ([d4edf5d](https://github.com/carlosrberto/actual-budget-mcp/commit/d4edf5d4ea9f230c39ac7991f668902fe2b1353e))


### Bug Fixes

* **enrollment:** call connected only a person the file has once ([561622c](https://github.com/carlosrberto/actual-budget-mcp/commit/561622c34045d64c32461cff0662816960c6b311))
* **enrollment:** make the steps true, and readable without seeing them ([93f2755](https://github.com/carlosrberto/actual-budget-mcp/commit/93f275553ddefb979c30de968373cb0a3516f0df))
* **enrollment:** name the server admin as who to ask ([0e08ac8](https://github.com/carlosrberto/actual-budget-mcp/commit/0e08ac8353e9cda6ff99c5d12a2cb9a766047d5d))
* **enrollment:** say plainly where a file person's access is set ([6912745](https://github.com/carlosrberto/actual-budget-mcp/commit/69127451604fa5f22f1feded796d36baf5ce85d7))
* **enrollment:** send an admin to the server admin to leave the file ([c667c0b](https://github.com/carlosrberto/actual-budget-mcp/commit/c667c0bc398058a7bc1a3319a0b307eb9a5b24e0))
* **enrollment:** tell an admin of the page from the server admin ([f35883a](https://github.com/carlosrberto/actual-budget-mcp/commit/f35883a2b27336449a6e8c86ba0ec1475476c4f3))

## [0.3.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.2.0...v0.3.0) (2026-12-23)


### Features

* **actual:** ask which budgets a key opens ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([48fb37d](https://github.com/carlosrberto/actual-budget-mcp/commit/48fb37ddf2d0732e37dbe0f27640e6a222570f95))
* **actual:** update or delete one plain transaction ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([92bcac4](https://github.com/carlosrberto/actual-budget-mcp/commit/92bcac4b72d66dfbc03de494dd29645c0606d88e))
* **auth:** sign a person in at the provider ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([74a14b3](https://github.com/carlosrberto/actual-budget-mcp/commit/74a14b33dece0750c1e45fad0fa5f5fd4a0ace97))
* **cli:** enrollment new-key and enrollment backup ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([22f4dc5](https://github.com/carlosrberto/actual-budget-mcp/commit/22f4dc57dab9621c0ad13ecaa2a11ae89da413d2))
* **enrollment:** a database for enrolled people ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([33b3804](https://github.com/carlosrberto/actual-budget-mcp/commit/33b38048a1a027aa2c3e2034031dc6f9a72a2902))
* **enrollment:** an admin's view of the people ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([a402fda](https://github.com/carlosrberto/actual-budget-mcp/commit/a402fdaa3068de8c257e07f049d39a915bf2a904))
* **enrollment:** enroll, replace and remove a key ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([ed65e1e](https://github.com/carlosrberto/actual-budget-mcp/commit/ed65e1ea60a14647355482742a6b4daf27da34d1))
* **enrollment:** seal a credential to its row ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([0c7d354](https://github.com/carlosrberto/actual-budget-mcp/commit/0c7d35415638068bc46d32f3e3c52386794b2271))
* **enrollment:** serve who enrolled beside the principals file ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([417054a](https://github.com/carlosrberto/actual-budget-mcp/commit/417054a989c74da9bcedc0349ae398215bd95d03))
* **enrollment:** sign in to the page ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([86483ea](https://github.com/carlosrberto/actual-budget-mcp/commit/86483eaa124700759703ad867e7c228091ce259d))
* **enrollment:** the enrolled people's rows ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([dbf1ee3](https://github.com/carlosrberto/actual-budget-mcp/commit/dbf1ee359ecb051b2e646b293b39a478776653b4))
* **principals:** a directory answers over several lists of people ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([c5397d7](https://github.com/carlosrberto/actual-budget-mcp/commit/c5397d723c0b0fbc36f35354f2b156a38bd20b66))
* **principals:** try a credential that is nobody's yet ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([de27e39](https://github.com/carlosrberto/actual-budget-mcp/commit/de27e391bb192333b7fcebffed917741a2e74fe1))
* **tools:** create a split or a transfer between accounts ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([b7673c6](https://github.com/carlosrberto/actual-budget-mcp/commit/b7673c6d7ed9a8b01bbaaa8effce51a291a5c8d8))
* **tools:** update_transaction and delete_transaction, and a guide ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([ea8b4c0](https://github.com/carlosrberto/actual-budget-mcp/commit/ea8b4c03ef50618176d576c96eef58bb1751135b))
* **transport:** pages for a browser under a path ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([cda6883](https://github.com/carlosrberto/actual-budget-mcp/commit/cda6883b2e2c73019abc8e6091f58ba82fb8f276))


### Bug Fixes

* **actual:** add a split that a rule would split too ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([47dcb23](https://github.com/carlosrberto/actual-budget-mcp/commit/47dcb230e93470a9ab3d5cb43a89e7a68f2c206f))
* **actual:** don't wait to remove a copy that a retry can't ([001b488](https://github.com/carlosrberto/actual-budget-mcp/commit/001b4886f390f4851143c65e964dabdc6be1fd80))
* **actual:** leave no copy behind when a write lands as it is removed ([bcc945e](https://github.com/carlosrberto/actual-budget-mcp/commit/bcc945efdc0e572487bb3f1011c8ae7caf013f8c))
* **actual:** link a new transaction to the schedule it pays ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([ff31db0](https://github.com/carlosrberto/actual-budget-mcp/commit/ff31db0f4378a9e9c1c61144e6c655ae17a74fe3))
* **actual:** say why no schedule was looked for, and only when it matters ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([ab1044d](https://github.com/carlosrberto/actual-budget-mcp/commit/ab1044ddb47dd1e89ece2e324aa2dbf1375c7065))
* **enrollment:** check who sent a form again once it is read ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([79fea69](https://github.com/carlosrberto/actual-budget-mcp/commit/79fea69b24887349ada2a33e199ddfca6bacdd57))
* **enrollment:** hold an enrolled identity to the file's rule ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([32ef4d2](https://github.com/carlosrberto/actual-budget-mcp/commit/32ef4d2902c615e1e6161531863443f710dd756b))
* **enrollment:** know a folder named with two dots as inside ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([0b8c9bf](https://github.com/carlosrberto/actual-budget-mcp/commit/0b8c9bfb4a7a51eaef316903699afabfe089f127))
* **enrollment:** refuse a backup that came out damaged ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([535a3c5](https://github.com/carlosrberto/actual-budget-mcp/commit/535a3c5bd54ae3bede70e7bf6ed4280fbca922a4))
* **enrollment:** take each sign-in's state once ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([51d5407](https://github.com/carlosrberto/actual-budget-mcp/commit/51d54073f8911c945966047eb7c7197815a59a88))
* **enrollment:** write a backup without holding the database ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([46dcb47](https://github.com/carlosrberto/actual-budget-mcp/commit/46dcb472c1da23308d3b76b0f96981bbab30b737))
* **log:** both sides of an unconfirmed transfer, and no payee not made ([#17](https://github.com/carlosrberto/actual-budget-mcp/issues/17)) ([0ed2296](https://github.com/carlosrberto/actual-budget-mcp/commit/0ed2296f8f67193450a4ffe8e398022b6e31f394))
* **principals:** never serve a changed row from a kept source ([#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21)) ([914f062](https://github.com/carlosrberto/actual-budget-mcp/commit/914f062cc2bb0ab5802cab548d1baebfc907d5d0))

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
