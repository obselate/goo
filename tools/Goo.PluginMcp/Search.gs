package Goo.PluginMcp

import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.IO
import System.Linq
import System.Reflection
import System.Text
import System.Text.Json
import System.Text.Json.Nodes
import System.Text.RegularExpressions
import System.Xml
import System.Xml.Linq

partial class GooServer {
    private data class SearchUnit(
        Path string,
        Hash string,
        Id string,
        Heading string,
        Parent string,
        Start int32,
        End int32,
        Text string,
        IndexText string,
        Words Dictionary[string, int32],
        Names HashSet[string],
        Identifier string,
        Name string,
        DefinitionNames[]string,
        Owner string,
        Symbol string,
        WordTotal int32
    ) { }

    private data class IndexedDocument(
        Modified int64,
        Length int64,
        AssemblyModified int64,
        AssemblyLength int64,
        Units[]SearchUnit,
        AssemblyHash string
    ) { }
    private let Index ConcurrentDictionary[string, IndexedDocument] = ConcurrentDictionary[string, IndexedDocument](
        StringComparer.Ordinal
    )

    func Units(path string, filename string)[]SearchUnit {
        let bundled = filename.StartsWith(BundlePrefix, StringComparison.Ordinal)
        let modified = if bundled {
            0L
        } else {
            FileInfo(filename).LastWriteTimeUtc.Ticks
        }
        let length = if bundled {
            int64(BundledFiles[filename.Substring(BundlePrefix.Length)].Length)
        } else {
            FileInfo(filename).Length
        }
        let assemblyPath = AssemblyFor(path, filename)
        let assemblyExists = assemblyPath != "" && File.Exists(assemblyPath)
        let assemblyModified = if assemblyExists {
            FileInfo(assemblyPath).LastWriteTimeUtc.Ticks
        } else {
            0L
        }
        let assemblyLength = if assemblyExists {
            FileInfo(assemblyPath).Length
        } else {
            0L
        }
        if Index.TryGetValue(filename, out var cached) &&
            cached.Modified == modified &&
            cached.Length == length &&
            cached.AssemblyModified == assemblyModified &&
            cached.AssemblyLength == assemblyLength {
            return cached.Units
        }
        let bytes = DocumentBytes(filename)
        let digest = Hash(bytes)
        let result = List[SearchUnit]()
        if path.EndsWith(".xml", StringComparison.Ordinal) {
            let declarations = Declarations(assemblyPath)
            let xml = XDocument.Parse(
                Encoding.UTF8.GetString(bytes),
                LoadOptions.SetLineInfo | LoadOptions.PreserveWhitespace
            )
            for member in xml.Descendants("member") {
                let name = member.Attribute("name")?.Value ?? ""
                if declarations.Count > 0 && !declarations.ContainsKey(name) && name.StartsWith("P:", StringComparison.Ordinal) {
                    continue
                }
                let parts = name.Substring(2).Split('(')[0].Split('.')
                let memberName = Regex.Replace(
                    string.Join(
                        ".",
                        parts.TakeLast(
                            if name.StartsWith("T:") {
                                1
                            } else {
                                2
                            }
                        )
                    ),
                    "`+[0-9]+",
                    ""
                )
                let identifier = memberName.Split('.').Last()
                let summary = XmlText(member.Element("summary"))
                let declaration = if declarations.TryGetValue(name, out var signature) {
                    signature
                } else {
                    "Declaration unavailable"
                }
                let body = StringBuilder(memberName + "\n\n" + declaration + "\n\n" + summary)
                for child in member.Elements().Where(x -> x.Name.LocalName != "summary") {
                    body.Append("\n\n").Append(child.Name.LocalName)
                    let parameter = child.Attribute("name")?.Value ?? child.Attribute("cref")?.Value ?? ""
                    if parameter != "" {
                        body.Append(" ").Append(parameter)
                    }
                    body.Append(": ").Append(XmlText(child))
                }
                let text = body.ToString()
                let words = WordCounts(text)
                let start = IXmlLineInfo(member).LineNumber
                result.Add(
                    SearchUnit(
                        path,
                        digest,
                        name,
                        memberName,
                        "",
                        start,
                        start + Lines(member.ToString(SaveOptions.DisableFormatting)).Length - 1,
                        text,
                        text,
                        words,
                        HashSet[string](Words(memberName)),
                        identifier,
                        Stem(CaseFold(identifier)),
                        DefinitionNameParts(memberName),
                        if name.StartsWith("T:") {
                            ""
                        } else {
                            CaseFold(string.Join(".", parts.Take(parts.Length - 1)))
                        },
                        CaseFold(memberName),
                        words.Values.Sum()
                    )
                )
            }
        } else {
            let lines = Lines(Encoding.UTF8.GetString(bytes))
            let starts = List[int32](){0}
            var fence = ""
            for i in 0 ... lines.Length {
                let trimmed = lines[i].TrimStart()
                if trimmed.StartsWith("```") || trimmed.StartsWith("~~~") {
                    let marker = trimmed.Substring(0, 3)
                    fence = if fence == marker {
                        ""
                    } else if fence == "" {
                        marker
                    } else {
                        fence
                    }
                }
                if fence == "" && i > 0 && Regex.IsMatch(lines[i], "^#{1,6} ") {
                    starts.Add(i)
                }
            }
            starts.Add(lines.Length)
            var parent = ""
            for i in 0 ... (starts.Count - 1) {
                let start = starts[i]
                var end = starts[i + 1]
                let depth = if start < lines.Length {
                    Regex.Match(lines[start], "^#{1,6}(?= )").Length
                } else {
                    0
                }
                if depth == 1 {
                    end = lines.Length
                }
                if depth >= 2 {
                    for next in(i + 1) ... (starts.Count - 1) {
                        let nextDepth = Regex.Match(lines[starts[next]], "^#{1,6}(?= )").Length
                        if nextDepth <= depth {
                            break
                        }
                        end = starts[next + 1]
                    }
                }
                let heading = if start < lines.Length {
                    lines[start]
                } else {
                    ""
                }
                if heading.StartsWith("## ") {
                    parent = heading
                    if heading.StartsWith("## `") {
                        let summary = lines
                            .Skip(start + 1)
                            .Take(Math.Max(0, starts[i + 1] - start - 1))
                            .FirstOrDefault(
                            x -> x.Trim() != "" && !x.StartsWith("```") && !x.StartsWith("Source:") && !x.StartsWith(
                                "Sources:"
                            ) &&
                                !x.StartsWith("- [")
                        ) ??
                            ""
                        if summary != "" {
                            parent += "\n" + summary
                        }
                    }
                }
                let context = if heading.StartsWith("###") {
                    parent
                } else {
                    ""
                }
                let text = string.Join("\n", lines.Skip(start).Take(end - start))
                let ownText = string.Join("\n", lines.Skip(start).Take(starts[i + 1] - start))
                let contextHeading = context.Split('\n')[0]
                let sentenceEnd = context.IndexOf(". ")
                let indexText = (
                    if sentenceEnd >= 0 {
                        context.Substring(0, sentenceEnd + 1)
                    } else {
                        context
                    }
                ) +
                    "\n" +
                    ownText
                let words = WordCounts(indexText)
                let memberName = Regex.Match(heading, "^#{2,6} `([^`(]+)").Groups[1].Value.Split('<')[0]
                let owner = Regex.Match(context, "^## `([^`< :(]+)").Groups[1].Value
                let symbol = if memberName == "" {
                    ""
                } else if heading.StartsWith("###") && owner != "" {
                    owner + "." + memberName
                } else {
                    memberName
                }
                result.Add(
                    SearchUnit(
                        path,
                        digest,
                        digest.Substring(0, 12) + ":" + (start + 1).ToString(),
                        heading,
                        context,
                        start + 1,
                        end,
                        text,
                        indexText,
                        words,
                        HashSet[string](Words(contextHeading + "\n" + heading)),
                        memberName,
                        Stem(CaseFold(memberName)),
                        DefinitionNameParts(symbol),
                        CaseFold(owner),
                        CaseFold(symbol),
                        words.Values.Sum()
                    )
                )
            }
        }
        let units = result.ToArray()
        Index[filename] = IndexedDocument(
            modified,
            length,
            assemblyModified,
            assemblyLength,
            units,
            if assemblyExists {
                Hash(File.ReadAllBytes(assemblyPath))
            } else {
                ""
            }
        )
        return units
    }

    func Search(a JsonObject) JsonObject {
        let query = S(a, "query")
        let queryWords = Words(query).Distinct().ToList()
        let terms = queryWords.Where(x -> !StopWords.Contains(x)).ToList()
        let limit = I(a, "limit")
        Require(
            terms.Count > 0 && query.Length <= 256 && limit >= 1 && limit <= 20,
            "Supply a query of 1-256 characters and a limit of 1-20"
        )
        let queryName = CaseFold(Regex.Replace(query.Trim(), "[\\[(<].*$", ""))
        let symbolQuery = if Regex.IsMatch(queryName, "^[\\p{L}_][\\p{L}\\p{N}_]*(?:\\.[\\p{L}_][\\p{L}\\p{N}_]*)*$") {
            queryName
        } else {
            ""
        }
        let root = Source(S(a, "repository"))
        let packages = PackageDocuments(S(a, "project"))
        let units = List[SearchUnit]()
        let documents = Documents(root)
        for relative in documents.Where(x -> x.EndsWith(".md") || x.EndsWith(".xml")) {
            units.AddRange(Units(relative, Document(root, relative, documents)))
        }
        for entry in packages {
            units.AddRange(Units(entry.Key, entry.Value))
        }
        let frequencies = terms.ToDictionary(term -> term, term -> units.Count(x -> x.Words.ContainsKey(term)))
        let average = if units.Count > 0 {
            Math.Max(1.0, units.Average(x -> double(x.WordTotal)))
        } else {
            1.0
        }
        let ranked = units
            .Select(
            unit -> {
                var score = 0.0
                var matched = 0
                let length = unit.WordTotal
                for term in terms {
                    if !unit.Words.TryGetValue(term, out var count) {
                        continue
                    }
                    matched++
                    let idf = Math.Log(1 + (units.Count - frequencies[term] + 0.5) / (frequencies[term] + 0.5))
                    score += idf * count * 2.2 / (count + 1.2 * (0.5 + 0.5 * length / average))
                    if unit.Names.Contains(term) {
                        score += idf * 0.4
                    }
                    if unit.Name == term {
                        score += idf * 2
                    }
                }
                score *= Math.Pow(double(matched) / terms.Count, 2)
                if terms.Count >= 2 && unit.Heading.StartsWith("#") && !unit.Heading.Contains('`') {
                    score *= 2
                }
                let defines = symbolQuery != "" &&
                    unit.Symbol != "" &&
                    (
                    unit.Symbol == symbolQuery || unit.Symbol.Length > symbolQuery.Length && unit.Symbol.EndsWith(
                        symbolQuery,
                        StringComparison.Ordinal
                    ) &&
                        unit.Symbol[unit.Symbol.Length - symbolQuery.Length - 1] == '.' ||
                        symbolQuery.Length > unit
                        .Symbol
                        .Length &&
                        symbolQuery.EndsWith(unit.Symbol, StringComparison.Ordinal) &&
                        symbolQuery[symbolQuery.Length - unit.Symbol.Length - 1] == '.'
                )
                var named = !defines && unit.DefinitionNames.Length > 1
                var nameTerms = 0
                if named {
                    for part in unit.DefinitionNames {
                        if !queryWords.Contains(part) {
                            named = false
                            break
                        }
                        if !StopWords.Contains(part) {
                            nameTerms++
                        }
                    }
                    named = named &&
                        (
                        if unit.Owner == "" {
                            nameTerms == terms.Count
                        } else {
                            nameTerms * 3 >= terms.Count * 2 || queryWords.Contains(unit.Name) &&
                                (
                                unit.Identifier.Contains('_') || Regex.IsMatch(
                                    unit.Identifier,
                                    "[\\p{Ll}0-9]\\p{Lu}|\\p{Lu}\\p{Lu}\\p{Ll}"
                                )
                            )
                        }
                    )
                }
                if named {
                    score *= 2
                }
                return (Unit: unit, Score: score, Defines: defines, Named: named)
            }
        )
            .Where(x -> x.Score > 0)
            .OrderByDescending(x -> x.Defines)
            .ThenByDescending(x -> x.Score)
            .ThenBy(x -> x.Unit.Path, StringComparer.Ordinal)
            .ThenBy(x -> x.Unit.Start)
            .ToArray()
        if ranked.Length > 1 &&
            !ranked[0].Defines &&
            !ranked[0].Named &&
            ranked[0]
            .Unit
            .Identifier != "" &&
            ranked[0]
            .Unit
            .Owner != "" &&
            !terms
            .Contains(ranked[0].Unit.Name) {
            let first = ranked[0]
            let own = Array.FindIndex(
                ranked,
                x -> x.Unit.Path == first.Unit.Path && x.Unit.Owner == first.Unit.Owner && terms.Contains(
                    x.Unit.Name
                ) &&
                    Regex.IsMatch(
                    first.Unit.Text,
                    "(?<![\\p{L}\\p{N}_])" + Regex.Escape(x.Unit.Identifier) + "(?![\\p{L}\\p{N}_])"
                )
            )
            if own > 0 {
                let selected = ranked[own]
                Array.Copy(ranked, 0, ranked, 1, own)
                ranked[0] = selected
            }
        }
        let results = JsonArray()
        for item in ranked.Take(int32(limit)) {
            let unit = item.Unit
            let excerpt = Excerpt(
                unit,
                terms,
                if results.Count == 0 {
                    600
                } else if results.Count < 3 {
                    360
                } else {
                    96
                }
            )
            results.Add(
                JsonObject(){
                    ["path"] = unit.Path,
                    ["section"] = unit.Heading,
                    ["section_id"] = unit.Id,
                    ["line"] = unit.Start,
                    ["excerpt"] = excerpt
                }
            )
        }
        return JsonObject(){
            ["mode"] = if ranked.Length == 0 {
                "none"
            } else {
                "ranked"
            },
            ["total"] = ranked.Length,
            ["packages"] = PackageStatus(packages),
            ["results"] = results
        }
    }

    func Excerpt(unit SearchUnit, terms List[string], cap int32) string {
        let text = unit.IndexText
        let width = cap - 8
        let positions = List[(Start int32, End int32, Term int32)]()
        for token in Regex.Matches(text, "[\\p{L}\\p{N}_]+(?:\\+\\+|#)?") {
            for word in Words(token.Value).Distinct() {
                let term = terms.IndexOf(word)
                if term >= 0 {
                    positions.Add((token.Index, token.Index + token.Length, term))
                }
            }
        }
        var start = 0
        var best = -1
        let counts = [terms.Count]int32
        var first = 0
        var last = 0
        var covered = 0
        var found = 0
        for position in positions {
            var candidate = Math.Max(0, position.Start - width / 4)
            if candidate > 0 && !char.IsWhiteSpace(text[candidate - 1]) {
                while candidate < position.Start && !char.IsWhiteSpace(text[candidate]) {
                    candidate++
                }
            }
            while last < positions.Count && positions[last].End <= candidate + width {
                let term = positions[last].Term
                if counts[term] == 0 {
                    covered++
                }
                counts[term]++
                found++
                last++
            }
            while first < last && positions[first].Start < candidate {
                let term = positions[first].Term
                counts[term]--
                if counts[term] == 0 {
                    covered--
                }
                found--
                first++
            }
            let score = covered * 100 + Math.Min(found, 20)
            if score > best {
                best = score
                start = candidate
            }
        }
        if start > 0 && char.IsLowSurrogate(text[start]) {
            start--
        }
        var end = Math.Min(text.Length, start + width)
        if end < text.Length && end > start && char.IsHighSurrogate(text[end - 1]) {
            end--
        }
        return (
            if start > 0 {
                "... "
            } else {
                ""
            }
        ) +
            Regex
            .Replace(text.Substring(start, end - start), "\\s+", " ").Trim() +
            (
            if end < text.Length {
                " ..."
            } else {
                ""
            }
        )
    }

    shared {
        private let CaseFolding Dictionary[int32, string] = LoadCaseFolding()
        private let StopWords HashSet[string] = HashSet[string](
            Words(
                "a across an and are as at be by can do does for from get how i in into is it its my of on only or should than that the their them then this through to using when which while with without"
            )
        )

        func LoadCaseFolding() Dictionary[int32, string] {
            using let resource = Assembly.GetExecutingAssembly().GetManifestResourceStream(
                "Goo.PluginMcp.CaseFold.json"
            )!!
            return JsonSerializer.Deserialize[Dictionary[int32, string]](resource)
        }

        func CaseFold(value string) string {
            if value.All(x -> x <= '\u007f') {
                return value.ToLowerInvariant()
            }
            let result = StringBuilder(value.Length)
            var offset = 0
            for rune in value.EnumerateRunes() {
                if CaseFolding.TryGetValue(rune.Value, out var folded) {
                    result.Append(folded)
                } else {
                    result.Append(value, offset, rune.Utf16SequenceLength)
                }
                offset += rune.Utf16SequenceLength
            }
            return result.ToString()
        }

        func DefinitionNameParts(name string)[]string {
            if name == "" {
                return Array.Empty[string]()
            }
            let segments = name.Split('.')
            let parts = Words(segments[segments.Length - 1], false).Distinct().ToArray()
            return if parts.Length == 1 && segments.Length > 1 {
                Words(segments[segments.Length - 2], false).Concat(parts).Distinct().ToArray()
            } else {
                parts
            }
        }

        func Words(value string, includeIdentifiers bool = true) IEnumerable[string] {
            let split = Regex.Replace(value, "(?<=[\\p{Ll}0-9])(?=\\p{Lu})|(?<=\\p{Lu})(?=\\p{Lu}\\p{Ll})", " ")
            let words = Regex.Matches(CaseFold(split.Replace('_', ' ')), "[\\p{L}\\p{N}]+(?:\\+\\+|#)?").Select(
                x -> Stem(x.Value)
            )
            if !includeIdentifiers {
                return words
            }
            return words.Concat(
                Regex
                    .Matches(value, "[\\p{L}\\p{N}_]+(?:\\+\\+|#)?")
                    .Where(
                    x -> x.Value.Contains('_') || Regex.IsMatch(x.Value, "[\\p{Ll}0-9]\\p{Lu}|\\p{Lu}\\p{Lu}\\p{Ll}")
                )
                    .Select(x -> Stem(CaseFold(x.Value)))
            )
        }

        func Stem(term string) string {
            var result = term
            if result.EndsWith("ies") && result.Length > 4 {
                result = result.Substring(0, result.Length - 3) + "y"
            } else if result.EndsWith("s") && !result.EndsWith("ss") && result.Length > 3 {
                result = result.Substring(0, result.Length - 1)
            }
            if result.EndsWith("ied") && result.Length > 4 {
                result = result.Substring(0, result.Length - 3) + "y"
            } else if result.EndsWith("ing") && result.Length > 5 {
                result = result.Substring(0, result.Length - 3)
            } else if result.EndsWith("ed") && result.Length > 5 {
                result = result.Substring(0, result.Length - 2)
            }
            let stem = if result.EndsWith("e") && result.Length > 4 {
                result.Substring(0, result.Length - 1)
            } else {
                result
            }
            return switch stem {
                case "component": "cell"
                case "refresh": "rebuild"
                case "typefac": "font"
                case "screenshot": "captur"
                default: stem
            }
        }

        func WordCounts(value string) Dictionary[string, int32] -> Words(value).GroupBy(x -> x).ToDictionary(
            x -> x.Key,
            x -> x.Count()
        )

        func XmlText(element XElement?) string {
            if element == nil {
                return ""
            }
            let copy = XElement(element)
            for reference in copy
                .Descendants()
                .Where(
                x -> x
                    .Name
                    .LocalName == "see" ||
                    x
                    .Name
                    .LocalName == "seealso" ||
                    x
                    .Name
                    .LocalName == "paramref" ||
                    x
                    .Name
                    .LocalName == "typeparamref"
            )
                .ToArray() {
                reference.ReplaceWith(
                    XText(reference.Attribute("cref")?.Value ?? reference.Attribute("name")?.Value ?? reference.Value)
                )
            }
            return Regex.Replace(copy.Value, "\\s+", " ").Trim()
        }
    }
}
