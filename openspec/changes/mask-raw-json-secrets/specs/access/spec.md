## MODIFIED Requirements

### Requirement: AC-66 Secrets are masked in forms

Secrets in panel forms SHALL be shown masked and revealed by a button: every key in the catalogue `tools/schemagen` derives from the fork option types (keys ending with `key`, `password`, `secret`, `token`, `psk`, `passphrase` or `uuid`, plus `auth`, `auth_str`, `Authorization` and `Proxy-Authorization`, excluding `public_key`, matched case-insensitively across strings, lists and objects at any depth) and credential-bearing `url` and `download_url` addresses. Form edits SHALL write the full unmasked value into the draft while the Apply diff masks secrets on screen until revealed (AC-148), raw JSON editors SHALL mask secrets under AC-147, and the daemon SHALL mask MCP results by the same catalogue (AC-73).

#### Scenario: A password is masked and revealed by a button

- **GIVEN** a node form with a password
- **WHEN** the form opens
- **THEN** the password is masked, a button reveals it and the draft is untouched

#### Scenario: The full value goes into the diff

- **GIVEN** a password typed under the mask
- **WHEN** the edit is written
- **THEN** the draft and the underlying diff model carry the full value, while the Apply diff dialog masks it on screen until revealed

#### Scenario: A subscription URL is hidden after the host

- **GIVEN** a provider URL
- **WHEN** the form opens
- **THEN** the host is shown, the rest is revealed by a button and is editable

#### Scenario: A remote rule set URL is hidden after the host

- **GIVEN** a `remote` rule set with a credential-bearing URL
- **WHEN** its form opens
- **THEN** the address after the host is hidden and revealed by a button

#### Scenario: The Clash API secret is masked

- **GIVEN** the `experimental` section
- **WHEN** it opens
- **THEN** it opens with a form that hides the `clash_api` secret

#### Scenario: Secrets inside a JSON field

- **GIVEN** a field shown as JSON text that holds a secret key
- **WHEN** the form opens
- **THEN** the field is masked and read-only until revealed

#### Scenario: uuid is masked

- **GIVEN** a vless node
- **WHEN** its form opens
- **THEN** the `uuid` is hidden

#### Scenario: Headers in any case and as a list

- **GIVEN** an `Authorization` header in another case, given as a list
- **WHEN** the form opens
- **THEN** every string of it is hidden

#### Scenario: The catalogue rule

- **GIVEN** the fork option types
- **WHEN** the schema generator derives the secret catalogue
- **THEN** a key ending with `key`, `password`, `secret`, `token`, `psk`, `passphrase` or `uuid`, and `auth` and `auth_str`, is a secret, `public_key` is not

#### Scenario: The catalogue is printed into the schema

- **GIVEN** the generated schema
- **WHEN** it is read
- **THEN** it carries the secret catalogue

#### Scenario: MCP results are masked by the same list

- **GIVEN** a config with every catalogued key
- **WHEN** the daemon masks it for MCP
- **THEN** every catalogued key is hidden
