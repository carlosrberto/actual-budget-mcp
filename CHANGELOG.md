# Changelog

## [0.12.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.11.0...v0.12.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **config:** ACTUAL_OIDC_PUBLIC_URL is now ACTUAL_PUBLIC_URL. Rename it in the settings of a server that uses the oidc or oauth mode; its value stays the same. Without the new name the server doesn't start.

### Features

* **auth:** make tokens of this server's own, in an oauth mode ([ab3d997](https://github.com/carlosrberto/actual-budget-mcp/commit/ab3d9975d29c6aea83ee4717d713b7e54213fd2c))
* **auth:** read when someone signed in at the provider ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([33aeb4c](https://github.com/carlosrberto/actual-budget-mcp/commit/33aeb4cd41546f4fc9843719da7d5d07334d7e56))
* **cli:** print a link for the first admin, or a locked-out one ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([f98ecf6](https://github.com/carlosrberto/actual-budget-mcp/commit/f98ecf65d1072a12087f691b65903a47f24a970d))
* **config:** call this server's address ACTUAL_PUBLIC_URL ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([6cd2100](https://github.com/carlosrberto/actual-budget-mcp/commit/6cd21000929a290fd276b17c4ec8773f33be1872))
* **config:** let the page have passkeys and no provider ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([f0aaa18](https://github.com/carlosrberto/actual-budget-mcp/commit/f0aaa18e7731fd1c8a0b24c834081d773ba3c2c0))
* **enrollment:** ask before an app is let in, and list those that are ([1ef3798](https://github.com/carlosrberto/actual-budget-mcp/commit/1ef37984309944c48a5d61cdcd59d688fa812b1d))
* **enrollment:** call the page of passkeys Sign-in options ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([5bb1ed4](https://github.com/carlosrberto/actual-budget-mcp/commit/5bb1ed4a939df8013e525e82efe881e5489df3ba))
* **enrollment:** create a new passkey with a recovery code ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([080908b](https://github.com/carlosrberto/actual-budget-mcp/commit/080908bd918125e28874f3ef98290efec3433173))
* **enrollment:** make an admin by their group one here too ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([afd2409](https://github.com/carlosrberto/actual-budget-mcp/commit/afd24097c8bcd98eae66ba1719b7863d153b0c8c))
* **enrollment:** manage passkeys, invite people and make admins ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([7ac4600](https://github.com/carlosrberto/actual-budget-mcp/commit/7ac460023f20059979ca052f90d7943306d0c15a))
* **enrollment:** say at what time a passkey was added and used ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([20a64f4](https://github.com/carlosrberto/actual-budget-mcp/commit/20a64f4340efea6f7a3cf74f9ffed51c6215cc7a))
* **enrollment:** say at what time an app was connected ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([b09a51e](https://github.com/carlosrberto/actual-budget-mcp/commit/b09a51e344dec7b9d0b743070c3df37c1eef6a7d))
* **enrollment:** show the server's version in the menu ([12d1864](https://github.com/carlosrberto/actual-budget-mcp/commit/12d1864f87cce329bc7e65c9d9c1a77bdd3fb17a))
* **enrollment:** sign in with a passkey or at a provider ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([4070cd4](https://github.com/carlosrberto/actual-budget-mcp/commit/4070cd47a5dedd78815ec967888664c49b0a8596))
* **enrollment:** sign in with a passkey, or from a link ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([5175e8b](https://github.com/carlosrberto/actual-budget-mcp/commit/5175e8b5c2d81ca5d2d1a18fda267c1c68c30eeb))
* **enrollment:** tell who is in the file that they're connected ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([b17c7ae](https://github.com/carlosrberto/actual-budget-mcp/commit/b17c7ae933b0b86275236aafb36b276f6a1ee5cd))
* **passkeys:** check passkeys behind one module ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([ff5a050](https://github.com/carlosrberto/actual-budget-mcp/commit/ff5a050f67f8ec20c0e22426d2e3ff9687b7edc9))
* **passkeys:** keep accounts, passkeys, codes and links ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([b03cad7](https://github.com/carlosrberto/actual-budget-mcp/commit/b03cad752a944ddfa4e4b9219bd909826e8b912c))
* **passkeys:** keep who an account is at a provider ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([a10a457](https://github.com/carlosrberto/actual-budget-mcp/commit/a10a457d8a972ccfd0543a824a9e7727b99fb1ed))
* **storage:** let a command write beside a running server ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([4392d73](https://github.com/carlosrberto/actual-budget-mcp/commit/4392d73746620f9b86cb503e3a76e91464ceaf01))
* **transport:** send the server's icon to apps ([5c585c4](https://github.com/carlosrberto/actual-budget-mcp/commit/5c585c48fdc2619a4a3e789753ff83cbef6ee1e8))


### Bug Fixes

* **auth:** end a connection that two hold, and let no stranger fill it ([c63f01f](https://github.com/carlosrberto/actual-budget-mcp/commit/c63f01f137ebd1701d253681cec98e85111b10a5))
* **auth:** give a replaced token its 60 seconds once, restart or not ([560e123](https://github.com/carlosrberto/actual-budget-mcp/commit/560e12398fb2424c48066d3de882dc4267f3a430))
* **auth:** log why an app can't connect, and smoke test the mode ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([f73c9d3](https://github.com/carlosrberto/actual-budget-mcp/commit/f73c9d35faa14f1ea1af8a22155d5f3563597ebc))
* **config:** take an empty principals file as none with passkeys ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([08b8e5e](https://github.com/carlosrberto/actual-budget-mcp/commit/08b8e5e20fd81b695b2ca4564c32ba409f8c0b77))
* **deps:** update dependency @clack/prompts to v1.9.1 ([#58](https://github.com/carlosrberto/actual-budget-mcp/issues/58)) ([150730b](https://github.com/carlosrberto/actual-budget-mcp/commit/150730bc65a608f4b4e2076fb1440b144e383d51))
* **enrollment:** end the session of someone stopped meanwhile ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([9f03e93](https://github.com/carlosrberto/actual-budget-mcp/commit/9f03e93cd09be1ce1dbd2669d2f2e2d2abfd42c9))
* **enrollment:** have "Use another account" ask who they are ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([f12e86f](https://github.com/carlosrberto/actual-budget-mcp/commit/f12e86f9e41daf5b2e91170824b4ed97e9470ebe))
* **enrollment:** keep Cancel as wide as its text ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([960e126](https://github.com/carlosrberto/actual-budget-mcp/commit/960e126985ce572c15bc9f172abedd882d6e9a78))
* **enrollment:** keep the theme's button off the card ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([e59381b](https://github.com/carlosrberto/actual-budget-mcp/commit/e59381b0d1f19ac4b2fd85cf0f61af334deef438))
* **enrollment:** let a passkey page be left open or reloaded ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([84f5c67](https://github.com/carlosrberto/actual-budget-mcp/commit/84f5c673b66bd82f784239f026141558a5f1ae6a))
* **enrollment:** link no one else to who a provider refused ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([948866e](https://github.com/carlosrberto/actual-budget-mcp/commit/948866e954f7d6d1838a76fefcd4bfacfd659a4e))
* **enrollment:** name the page "Added apps", not "Apps" ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([d6459af](https://github.com/carlosrberto/actual-budget-mcp/commit/d6459afd2ef5d2610fe01ff5f0804a56a0cf4b97))
* **enrollment:** offer to generate a client secret, not "make one" ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([efd1198](https://github.com/carlosrberto/actual-budget-mcp/commit/efd11980f9801c7894c9c0adf035e1f471066948))
* **enrollment:** say "use another account", not "be someone else" ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([ae5b81e](https://github.com/carlosrberto/actual-budget-mcp/commit/ae5b81e3dc9e2a9b27bcfa4d1d7615e9d42028b2))
* **enrollment:** say more plainly what the apps pages are for ([#61](https://github.com/carlosrberto/actual-budget-mcp/issues/61)) ([25db766](https://github.com/carlosrberto/actual-budget-mcp/commit/25db766c7027f5f6abec479abf380c7caa23fd68))
* **enrollment:** say when only a part of a link was opened ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([1c9879f](https://github.com/carlosrberto/actual-budget-mcp/commit/1c9879f2bd8c24019e4607e252d8d7210b2c929d))
* **enrollment:** start after an admin link of another key file ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([fea5f32](https://github.com/carlosrberto/actual-budget-mcp/commit/fea5f3217811f6bacaa362dc6b5980cd8f59dd55))
* **enrollment:** take the link to a provider away by a reset ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([d8a2004](https://github.com/carlosrberto/actual-budget-mcp/commit/d8a20047ebc9205f1043cb394e9db059314ab12c))
* **enrollment:** turn off whoever the rule stopped, for passkeys ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([0206c78](https://github.com/carlosrberto/actual-budget-mcp/commit/0206c782a002ca2d0a6bfad96cc842282c67a560))
* **passkeys:** let only statements with no certificate through ([#62](https://github.com/carlosrberto/actual-budget-mcp/issues/62)) ([394c190](https://github.com/carlosrberto/actual-budget-mcp/commit/394c190bab00a92aa0dc6fa1cc436d74d265c798))

## [0.11.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.10.0...v0.11.0) (2026-12-31)


### Features

* **tools:** create, change and delete categories ([#54](https://github.com/carlosrberto/actual-budget-mcp/issues/54)) ([06fee7d](https://github.com/carlosrberto/actual-budget-mcp/commit/06fee7df1dbd94a5c3e7cfb17497cd2efe1b58b1))
* **tools:** create, change and delete category groups ([#54](https://github.com/carlosrberto/actual-budget-mcp/issues/54)) ([3a6f629](https://github.com/carlosrberto/actual-budget-mcp/commit/3a6f6297728215aeaed24ee08c267261788b3d8f))
* **tools:** list, create, change and delete rules ([#54](https://github.com/carlosrberto/actual-budget-mcp/issues/54)) ([44d2264](https://github.com/carlosrberto/actual-budget-mcp/commit/44d22642d98a3875219d428f0f4a245475ef908a))
* **tools:** merge payees ([#54](https://github.com/carlosrberto/actual-budget-mcp/issues/54)) ([f3afe27](https://github.com/carlosrberto/actual-budget-mcp/commit/f3afe271decc676e4f0a0420c8142936b354f119))


### Bug Fixes

* **actual:** keep an id from being read as part of a query ([7b078ff](https://github.com/carlosrberto/actual-budget-mcp/commit/7b078ff6ab43571d8e3587a3fa7bbf0fbf9863b6))

## [0.10.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.9.1...v0.10.0) (2026-12-30)


### Features

* **setup:** give apps Homebrew's command when it runs from there ([de199a2](https://github.com/carlosrberto/actual-budget-mcp/commit/de199a2e0933ba63c88718f544984f267d47c011))
* **tools:** refill a category up to an amount ([#51](https://github.com/carlosrberto/actual-budget-mcp/issues/51)) ([a7ef880](https://github.com/carlosrberto/actual-budget-mcp/commit/a7ef88028d4ddc5dbb5b8145d4f254a40626ee24))

## [0.9.1](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.9.0...v0.9.1) (2026-12-30)


### Bug Fixes

* **enrollment:** suit the sign-in page to whoever comes back too ([253fc3b](https://github.com/carlosrberto/actual-budget-mcp/commit/253fc3bdaac27e854927385ccfc6cf47ddb30bed))

## [0.9.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.8.0...v0.9.0) (2026-12-30)


### Features

* **actual:** read, change and try out budget automations ([#47](https://github.com/carlosrberto/actual-budget-mcp/issues/47)) ([d214d0c](https://github.com/carlosrberto/actual-budget-mcp/commit/d214d0cc12af954bff157ea1abc97bc97ab16249))
* **cli:** set up and edit a budget's connection with questions ([#46](https://github.com/carlosrberto/actual-budget-mcp/issues/46)) ([efa142a](https://github.com/carlosrberto/actual-budget-mcp/commit/efa142a652d7bec5117d12c54e2d758aeaa9de2e))
* **enrollment:** add switches, copy icons and a theme switch ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([ddaa344](https://github.com/carlosrberto/actual-budget-mcp/commit/ddaa3441f6246262f82e71af734dec18167fd295))
* **enrollment:** give the page a menu and copy buttons ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([b2cf170](https://github.com/carlosrberto/actual-budget-mcp/commit/b2cf1701c04e8a818fe6c3a6d1002ff154cc8583))
* **tools:** list, create, delete and apply budget automations ([#47](https://github.com/carlosrberto/actual-budget-mcp/issues/47)) ([e020fdc](https://github.com/carlosrberto/actual-budget-mcp/commit/e020fdc51c9b0010a4c6a8dacff6a882b0f6c5dc))
* **website:** give AI agents the docs as Markdown ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([17f49f2](https://github.com/carlosrberto/actual-budget-mcp/commit/17f49f21b5383daafa59e19acb3141d98f361436))
* **website:** give every page one width, and let the docs fill it ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([2ebc315](https://github.com/carlosrberto/actual-budget-mcp/commit/2ebc3151647b820fe7b98a79bfdcd4fa8840271f))
* **website:** open a diagram large ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([3df8ccc](https://github.com/carlosrberto/actual-budget-mcp/commit/3df8ccc12cc30bfeb0948661f8334c26af162edb))
* **website:** set the docs' tables as ledger pages ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([a8aa83c](https://github.com/carlosrberto/actual-budget-mcp/commit/a8aa83c25f16d8d05c505bcd021b7182147d3b6b))


### Bug Fixes

* **enrollment:** keep the page's menu as tall as the window ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([cbdcd1c](https://github.com/carlosrberto/actual-budget-mcp/commit/cbdcd1cb7c9c40b55b3d4fb9a1122c2e1924a369))
* **tools:** apply only the amounts the person said yes to ([#47](https://github.com/carlosrberto/actual-budget-mcp/issues/47)) ([959a43f](https://github.com/carlosrberto/actual-budget-mcp/commit/959a43fe457a4c7de4e2f7bcf16b9b67050498d2))
* **website:** copy a diagram whatever its ids and headings ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([8c594c5](https://github.com/carlosrberto/actual-budget-mcp/commit/8c594c5182bc3e94f4491b18da036a5daf91bb91))
* **website:** find a doc in no menu, whatever its folder ([e42de9e](https://github.com/carlosrberto/actual-budget-mcp/commit/e42de9e070df21efe28b21d6d7acca4c375c6699))
* **website:** open a diagram clearly larger than on the page ([#42](https://github.com/carlosrberto/actual-budget-mcp/issues/42)) ([4ae87c6](https://github.com/carlosrberto/actual-budget-mcp/commit/4ae87c63ba4a5226f282f0f40b3d09000cd84bbc))

## [0.8.0](https://github.com/carlosrberto/actual-budget-mcp/compare/v0.7.0...v0.8.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **enrollment:** the first start of this version updates the database of the enrollment page, and 0.7.0 refuses it from then on. Back it up with `enrollment backup` before upgrading; going back to 0.7.0 means restoring that backup.

### Features

* **enrollment:** add, rename and remove budgets on the page ([#34](https://github.com/carlosrberto/actual-budget-mcp/issues/34)) ([23329ac](https://github.com/carlosrberto/actual-budget-mcp/commit/23329ac2b2684c1e55200bd85bec2f650254fa29))
* **enrollment:** keep each budget of a person in a row of its own ([b67fbe5](https://github.com/carlosrberto/actual-budget-mcp/commit/b67fbe58e76671574689769baf39262834d88a81))
* **enrollment:** say when a start updates the database ([#34](https://github.com/carlosrberto/actual-budget-mcp/issues/34)) ([bba1c67](https://github.com/carlosrberto/actual-budget-mcp/commit/bba1c67525e013fb52d73496082883ab377ec9b5))
* let one person use several budgets ([#34](https://github.com/carlosrberto/actual-budget-mcp/issues/34)) ([e70489c](https://github.com/carlosrberto/actual-budget-mcp/commit/e70489c3c4fa3bcc33658eaab304c660443683c8))
* **principals:** refresh one person, and keep one budget's request keys ([65df9e2](https://github.com/carlosrberto/actual-budget-mcp/commit/65df9e2059d311de373e0b28c0ef7e0fdbfbcd69))
* **tools:** change the budgeted amounts of a month ([545eedf](https://github.com/carlosrberto/actual-budget-mcp/commit/545eedfc45225e2f7986968cc949e47a002dd2dc))
* **tools:** compare a bank statement, and add what is missing ([2b12d2e](https://github.com/carlosrberto/actual-budget-mcp/commit/2b12d2e77928be22d7067ac188bfc76d64252887))
* **tools:** fill in a new transaction from the person's rules ([#20](https://github.com/carlosrberto/actual-budget-mcp/issues/20)) ([6a9eded](https://github.com/carlosrberto/actual-budget-mcp/commit/6a9ededd9f8fb204bbb82097b5e1c00f9a92bbc9))
* **tools:** filter the spending summary and the search alike ([f2633eb](https://github.com/carlosrberto/actual-budget-mcp/commit/f2633eb5538a307e758f65513ea82b2d322e9c9a))
* **tools:** offer the tools of several budgets as one list ([9f0c982](https://github.com/carlosrberto/actual-budget-mcp/commit/9f0c98287b856df9607e8478c950809198f6b326))
* **tools:** say how a repeated budgeted amount is safe ([486b0f3](https://github.com/carlosrberto/actual-budget-mcp/commit/486b0f3470f6ff13e3d35557b7323a70a90060ea))
* **tools:** show each account's balance over time ([2ef004c](https://github.com/carlosrberto/actual-budget-mcp/commit/2ef004c37df6bd60a43dd809cc6646285663bfda))
* **tools:** show several categories side by side ([e96ddca](https://github.com/carlosrberto/actual-budget-mcp/commit/e96ddca2ce7301e54dd1a2d51cef19313617310e))
* **transport:** say what the server is, and ask before each change ([8c9034a](https://github.com/carlosrberto/actual-budget-mcp/commit/8c9034a26b22262e8f83b11970e16555292baa01))
* **writes:** add several transactions to one account in one change ([d704f84](https://github.com/carlosrberto/actual-budget-mcp/commit/d704f841e9a307283dd8d17a6bbf9305786183c5))
* **writes:** change, pay and create schedules ([#38](https://github.com/carlosrberto/actual-budget-mcp/issues/38)) ([a66edfe](https://github.com/carlosrberto/actual-budget-mcp/commit/a66edfe0e3f0292abf2fa93a1d38e3e1cda768d6))
* **writes:** let the rules fill in what a new transaction lacks ([7163069](https://github.com/carlosrberto/actual-budget-mcp/commit/71630690cd761fc62509a72b3b7513e8067a35a1))
* **writes:** set and move what is budgeted, from what it is now ([05c45dd](https://github.com/carlosrberto/actual-budget-mcp/commit/05c45dd55c2b4503bbeacd5d1d9885061731cf6c))


### Bug Fixes

* **enrollment:** log budget-replaced only when the budget was replaced ([41c2ef7](https://github.com/carlosrberto/actual-budget-mcp/commit/41c2ef75d4191065bdc59ac22b3fbb9d69b1e9ee))
* **enrollment:** replace a budget at a moved server, and say what stops ([edab035](https://github.com/carlosrberto/actual-budget-mcp/commit/edab035d33262615ae8634a220b5ff183f497ca4))
* **tools:** count what is surely missing in a doubtful group exactly ([400ac22](https://github.com/carlosrberto/actual-budget-mcp/commit/400ac225f815fa38772db41dbdb5c843fd777dd2))
* **tools:** have every change say how a repeat of it is safe ([#34](https://github.com/carlosrberto/actual-budget-mcp/issues/34)) ([5e87599](https://github.com/carlosrberto/actual-budget-mcp/commit/5e875995ee316ce3b8aae6d723e06dc7beba3b43))
* **tools:** keep the budget's text out of a refusal ([843884e](https://github.com/carlosrberto/actual-budget-mcp/commit/843884e117de456954ddc34bf9de635a3b071315))
* **tools:** make every tool easy to tell from the others ([63b66f0](https://github.com/carlosrberto/actual-budget-mcp/commit/63b66f0ffb47ea6d32566c13dbd9f3722d79649b))
* **tools:** put what a client may cut last in the guide ([#34](https://github.com/carlosrberto/actual-budget-mcp/issues/34)) ([3cf5438](https://github.com/carlosrberto/actual-budget-mcp/commit/3cf5438efbb7cb2facb6afeafb8e02a73cee779b))
* **tools:** send only a bill to its schedule, early ones once ([#40](https://github.com/carlosrberto/actual-budget-mcp/issues/40)) ([c2f21eb](https://github.com/carlosrberto/actual-budget-mcp/commit/c2f21eb901c913cf5e03ac08f42f880a5ecb3001))
* **tools:** settle the review of the report filters ([#37](https://github.com/carlosrberto/actual-budget-mcp/issues/37)) ([4650ba9](https://github.com/carlosrberto/actual-budget-mcp/commit/4650ba96f6e8a1b60b5bf38f86d3757be135c512))
* **transport:** a bank statement's text is never a request either ([c005bb5](https://github.com/carlosrberto/actual-budget-mcp/commit/c005bb50be96413564e7442e362f2dc663a26838))
* **writes:** complete a schedule only when it surely has no later day ([#38](https://github.com/carlosrberto/actual-budget-mcp/issues/38)) ([939bfc4](https://github.com/carlosrberto/actual-budget-mcp/commit/939bfc4fa22d2e044de86319ab525c0eb07ef96d))
* **writes:** keep Actual's schedules asleep in every sync ([feff1d9](https://github.com/carlosrberto/actual-budget-mcp/commit/feff1d9e2e8b894196bad3fc947de86454e06b96))
* **writes:** name every item at fault, grouped by why, in any number ([9b90c17](https://github.com/carlosrberto/actual-budget-mcp/commit/9b90c17966546e77fa9176cb2329272fbac2b9a0))
* **writes:** notice a linked early payment of any amount ([#38](https://github.com/carlosrberto/actual-budget-mcp/issues/38)) ([c376618](https://github.com/carlosrberto/actual-budget-mcp/commit/c37661882d73faf2c6ee18b1578dc8f70e1becb6))
* **writes:** read the clock once when several transactions are added ([48790c2](https://github.com/carlosrberto/actual-budget-mcp/commit/48790c29aeca24c20bc8a35c8337320c00d3804f))
* **writes:** refuse a move that no later call could say ([2a742df](https://github.com/carlosrberto/actual-budget-mcp/commit/2a742df0129f118a0fa37c2b25f024714aee495b))
* **writes:** refuse to pay a day that a linked payment may pay ([#38](https://github.com/carlosrberto/actual-budget-mcp/issues/38)) ([ef9ddc3](https://github.com/carlosrberto/actual-budget-mcp/commit/ef9ddc353599f8ef46b577205fb64411c25a56ad))
* **writes:** tell what the rules did apart from what we did ([#20](https://github.com/carlosrberto/actual-budget-mcp/issues/20)) ([13cfe6b](https://github.com/carlosrberto/actual-budget-mcp/commit/13cfe6beefe91397c9f3164a4446d62d34c69cc7))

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
