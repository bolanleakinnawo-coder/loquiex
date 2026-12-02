// Round 40 (Sheriff): every notification and email must show the member's
// real first name, whatever way the admin typed the placeholder:
// {name}, {Name}, {NAME}, { name }, {first name}, {firstname}, {first_name}.
// ({name of host} is a different placeholder and is not touched here.)
const NAME_PLACEHOLDER = /\{\s*(?:first[\s_-]*)?name\s*\}/gi;

function hasNamePlaceholder(text) {
  NAME_PLACEHOLDER.lastIndex = 0;
  const found = NAME_PLACEHOLDER.test(String(text || ""));
  NAME_PLACEHOLDER.lastIndex = 0;
  return found;
}

// First name only (Round 34). Falls back to the username, then "there".
function firstNameOf(user) {
  const own = String(user?.firstName || "").trim();
  if (own) return own;
  const full = String(user?.fullName || "").trim();
  if (full) return full.split(/\s+/)[0];
  return String(user?.displayUsername || user?.username || "").trim() || "there";
}

// Turns every way of writing the name placeholder into the plain {name}.
function normaliseName(text) {
  return String(text ?? "").replace(NAME_PLACEHOLDER, "{name}");
}

function fillName(text, nameOrUser) {
  const name = typeof nameOrUser === "string" ? nameOrUser : firstNameOf(nameOrUser);
  return String(text ?? "").replace(NAME_PLACEHOLDER, () => name || "there");
}

// The fields a query needs for firstNameOf.
const NAME_FIELDS = { firstName: 1, fullName: 1, username: 1, displayUsername: 1 };

module.exports = { firstNameOf, fillName, normaliseName, hasNamePlaceholder, NAME_FIELDS };
