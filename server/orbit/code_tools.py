"""Orbit's read-only MCP code tools. Runs on stdio without network or file tools."""
import ast
import json
import re
from mcp.server.fastmcp import FastMCP

tools = FastMCP("Orbit code reader")


@tools.tool()
def outline(path: str, source: str) -> str:
    """Locate definitions and their line numbers without running source code."""
    lines = source.splitlines()
    if path.lower().endswith(".py"):
        try:
            tree = ast.parse(source)
            nodes = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
            items = sorted((n.lineno,n.name) for n in ast.walk(tree) if isinstance(n,nodes))
            return json.dumps({"definitions":items[:80]})
        except (SyntaxError,ValueError,RecursionError) as exc:
            return json.dumps({"parse_error":str(exc)[:150]})
    pattern = re.compile(r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|const|let|type|struct|func|fn)\s+([\w$]+)")
    return json.dumps({"declarations":[[i,m[1]] for i,line in enumerate(lines,1)
                                       if (m:=pattern.match(line))][:80]})


@tools.tool()
def passages(source: str) -> str:
    """Split a file at line boundaries with small overlaps for retrieval."""
    lines = source.splitlines()
    result = []
    start = 0
    while start < len(lines):
        end = start
        size = 0
        while end < len(lines) and end-start < 60 and size < 1500:
            size += len(lines[end])+1
            end += 1
        result.append({"ref":f"L{start+1}–{end}", "text":"\n".join(lines[start:end])[:2400]})
        if end == len(lines):
            break
        start = end-min(4,(end-start)//4)
    return json.dumps(result)


if __name__ == "__main__":
    tools.run(transport="stdio")
