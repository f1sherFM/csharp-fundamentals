"""Build and run C# examples in the course Markdown using a local .NET 10 SDK."""
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
FENCE = re.compile(r"^```(\w+)([^\n]*)\n(.*?)\n^```$", re.MULTILINE | re.DOTALL)
DOTNET = os.environ.get("CSHARP_DOTNET", "dotnet")
ENV = {
    **os.environ,
    "DOTNET_CLI_TELEMETRY_OPTOUT": "1",
    "DOTNET_NOLOGO": "1",
    "DOTNET_SKIP_FIRST_TIME_EXPERIENCE": "1",
    "DOTNET_SYSTEM_GLOBALIZATION_INVARIANT": "1",
}


def run(args, cwd, stdin=None):
    return subprocess.run(
        [DOTNET, *args], cwd=cwd, input=stdin, text=True, capture_output=True,
        encoding="utf-8", timeout=60, env=ENV,
    )


def check():
    count = 0
    with TemporaryDirectory(prefix="csharp-lectures-") as directory:
        project = Path(directory)
        (project / "Course.csproj").write_text(
            '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'
            '<OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework>'
            '<ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>'
            '</PropertyGroup></Project>', encoding="utf-8",
        )
        restored = run(["restore"], project)
        if restored.returncode:
            raise RuntimeError(restored.stdout + restored.stderr)

        for lecture in sorted((ROOT / "content/lectures").glob("*.md")):
            fences = FENCE.findall(lecture.read_text(encoding="utf-8"))
            for index, (language, metadata, source) in enumerate(fences):
                if language != "csharp":
                    continue
                count += 1
                case = f"{lecture.stem}, блок C# #{count}"
                expectation = metadata.strip().split()
                following = fences[index + 1:]
                stdin = ""
                if following and following[0][0] == "stdin":
                    stdin = following[0][2] + "\n"
                    following = following[1:]
                (project / "Program.cs").write_text(source, encoding="utf-8")
                built = run(["build", "--no-restore", "-v:q"], project)
                if expectation[:1] == ["error"]:
                    if built.returncode == 0 or f"error {expectation[1]}" not in built.stdout:
                        raise RuntimeError(f"{case}\n{built.stdout}\n{built.stderr}")
                    continue
                if built.returncode:
                    raise RuntimeError(f"{case}\n{built.stdout}\n{built.stderr}")
                result = run(["bin/Debug/net10.0/Course.dll"], project, stdin)
                if expectation[:1] == ["throws"]:
                    if result.returncode == 0 or expectation[1] not in result.stderr:
                        raise RuntimeError(f"{case}\n{result.stdout}\n{result.stderr}")
                    continue
                if not following or following[0][0] != "output":
                    raise RuntimeError(f"{case}: отсутствует ожидаемый вывод")
                expected = following[0][2] + "\n"
                if result.returncode or expected != result.stdout:
                    raise RuntimeError(
                        f"{case}\nожидалось {expected!r}, получено {result.stdout!r}\n{result.stderr}"
                    )
    print(f"Проверено блоков C#: {count}")


if __name__ == "__main__":
    check()
