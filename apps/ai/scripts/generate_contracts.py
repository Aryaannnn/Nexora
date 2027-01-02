"""Turns the shared JSON Schemas into Pydantic models.

Run it through `npm run contracts:generate`, which also updates the TypeScript types.
"""

import subprocess
import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = AI_ROOT.parents[1] / "packages" / "contracts" / "schemas"
OUTPUT = AI_ROOT / "app" / "contracts" / "generated"

# Shapes that only Node.js and the browser use. The login ones matter most: this service
# must never handle passwords or tokens. See docs/decisions/0001-two-backend-services.md.
NODE_ONLY = {
    *("credentials", "session", "user"),
    *("answer-event", "conversation", "edit-message", "message", "send-message"),
    *("receipt", "regenerate-message", "tool-use"),
    *("add-task", "change-task", "task"),
    *("answer-reminder", "due-reminders", "reminder"),
    # Memories belong to Node.js. Python cannot read or write them.
    *("add-memory", "change-memory", "memory", "memory-settings"),
    *("answer-memory", "memory-card"),  # Nor can it say yes to one.
    *("transcript", "listen-event"),  # What the browser gets.
    "document",  # Python knows a file only by its ID, never by its name.
    *("search-progress", "search-results", "source"),
    # Python can suggest a plan, but it has no shape to say yes to one.
    *("answer-plan", "edit-plan", "email-draft", "study-plan"),
}


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "__init__.py").touch()

    for schema in sorted(SCHEMAS.glob("*.schema.json")):
        shape = schema.name.removesuffix(".schema.json")
        if shape in NODE_ONLY:
            continue
        name = shape.replace("-", "_") + ".py"
        command = [
            *(sys.executable, "-m", "datamodel_code_generator"),
            *("--input", str(schema), "--input-file-type", "jsonschema"),
            *("--output", str(OUTPUT / name)),
            *("--output-model-type", "pydantic_v2.BaseModel"),
            *("--target-python-version", "3.13"),
            # JSON uses requestId and Python uses request_id. The alias links them.
            *("--snake-case-field", "--allow-population-by-field-name"),
            *("--use-title-as-name", "--enum-field-as-literal", "all"),
            *("--use-schema-description", "--use-field-description"),
            "--use-annotated",
            *("--formatters", "builtin"),
            "--disable-timestamp",
        ]
        subprocess.run(command, check=True)  # noqa: S603 - fixed command, no user input
        print(f"generated {name}")


if __name__ == "__main__":
    main()
