# auth

Turns a request into a principal (a person) or a refusal. One module
per auth mode (`stdio`, `tokens`, `oidc`, ...), all behind one
interface; adding a mode must not change the others.

Knows how to recognise a person, nothing about Actual. A request
matching no one, or more than one, is refused.
