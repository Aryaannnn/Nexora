import ast
import math
import operator
import re
from collections.abc import Callable
from typing import Annotated

from pydantic import AfterValidator, Field

from app.tools.base import Arguments, Tool, ToolContext, ToolError

Number = int | float

MAX_LENGTH = 200
MAX_BITS = 1000  # A whole number of about 300 digits.

OPERATORS: dict[type[ast.operator], Callable[[Number, Number], Number]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: lambda base, exponent: power(base, exponent),
}
SIGNS: dict[type[ast.unaryop], Callable[[Number], Number]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

# How people write maths, and how Python writes it.
SPELLINGS = str.maketrans({"×": "*", "÷": "/", "−": "-", "^": "**"})


def clean(expression: str) -> str:
    """Accepts numbers and basic maths. Everything else is refused here."""
    expression = expression.strip().translate(SPELLINGS)
    expression = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", expression)  # 1,000 is 1000.
    if not re.fullmatch(r"[0-9.+\-*/%() ]+", expression):
        raise ValueError("use only numbers, brackets and + - * / // % **")
    check(parse(expression))
    return expression


def parse(expression: str) -> ast.expr:
    """Python's own reader turns the text into a tree. Reading does not run anything."""
    try:
        return ast.parse(expression, mode="eval").body
    except (SyntaxError, ValueError, MemoryError, RecursionError) as error:
        raise ValueError("this is not a complete calculation") from error


def check(node: ast.expr) -> None:
    """Allows numbers, signs and the operators above. No names, no calls, nothing else."""
    match node:
        case ast.Constant(value=int() | float()):
            return
        case ast.UnaryOp(op=op, operand=operand) if type(op) in SIGNS:
            check(operand)
        case ast.BinOp(left=left, op=op, right=right) if type(op) in OPERATORS:
            check(left)
            check(right)
        case _:
            raise ValueError("use only numbers, brackets and + - * / // % **")


def evaluate(node: ast.expr) -> Number:
    match node:
        case ast.Constant(value=int() | float() as value):
            return limited(value)
        case ast.UnaryOp(op=op, operand=operand):
            return SIGNS[type(op)](evaluate(operand))
        case ast.BinOp(left=left, op=op, right=right):
            return limited(OPERATORS[type(op)](evaluate(left), evaluate(right)))
        case _:
            raise ToolError("This calculation is not allowed.")


def power(base: Number, exponent: Number) -> Number:
    """Something like 9**9**9 would keep the computer busy for years, so look first."""
    if isinstance(base, int) and isinstance(exponent, int):
        if abs(base) > 1 and abs(exponent) * base.bit_length() > MAX_BITS + 100:
            raise ToolError("The result is too large.")
    result = base**exponent
    if isinstance(result, complex):
        raise ToolError("The result is not a real number.")
    return result


def limited(value: Number) -> Number:
    if isinstance(value, int):
        if value.bit_length() > MAX_BITS:
            raise ToolError("The result is too large.")
    elif not math.isfinite(value):
        raise ToolError("The result is too large.")
    return value


def written(value: Number) -> str:
    """Computers store 0.1 + 0.2 as 0.30000000000000004. Twelve digits hide that."""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e15:
        value = int(value)
    return str(value) if isinstance(value, int) else f"{value:.12g}"


class CalculateArguments(Arguments):
    expression: Annotated[
        str,
        AfterValidator(clean),
        Field(max_length=MAX_LENGTH, description="For example (12.5 + 3) * 4"),
    ]


class Calculate(Tool[CalculateArguments]):
    name = "calculate"
    description = (
        "Calculates exactly. Use it for every calculation, also easy ones. "
        "Knows numbers, brackets and + - * / // % **. "
        "Here % is the remainder: for 15% of 80, write 80 * 15 / 100."
    )
    arguments = CalculateArguments

    def describe(self, arguments: CalculateArguments) -> str:
        return arguments.expression

    async def run(
        self, arguments: CalculateArguments, context: ToolContext
    ) -> dict[str, object]:
        try:
            result = evaluate(parse(arguments.expression))
        except ZeroDivisionError as error:
            raise ToolError("Dividing by zero is not possible.") from error
        except OverflowError as error:
            raise ToolError("The result is too large.") from error
        return {"expression": arguments.expression, "result": written(result)}
