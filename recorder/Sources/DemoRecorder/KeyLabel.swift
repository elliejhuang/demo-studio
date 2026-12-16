import Foundation

/// Turns a key press into a shortcut label like "⌘D" or "⌥⇧↑", or nil when it must not be logged.
///
/// Privacy rule (docs/recorder-events.md): only shortcuts are logged, never typing.
///   - A press is logged only if ⌘ or ⌃ is held, or ⌥ is held with a key that doesn't type a
///     character (arrows, Delete, Return, Tab, F-keys…).
///   - Plain letters, digits and symbols, with or without Shift, are never logged.
///   - ⌥ + a letter/digit/symbol is never logged either: on a Mac that types a character
///     (⌥E → ´, ⌥2 → ™), so it's typing, not a shortcut.
///
/// Pure (no AppKit) so it can be unit tested; EventLogger converts CGEvent flags into `Modifiers`.
enum KeyLabel {
    struct Modifiers: OptionSet, Hashable {
        let rawValue: Int
        static let control = Modifiers(rawValue: 1 << 0)
        static let option = Modifiers(rawValue: 1 << 1)
        static let shift = Modifiers(rawValue: 1 << 2)
        static let command = Modifiers(rawValue: 1 << 3)
    }

    /// Names for keys that don't type a character, by macOS virtual key code
    /// (layout-independent, from Carbon's Events.h).
    static let specialKeys: [Int: String] = [
        36: "↩", 76: "⌤", 48: "⇥", 49: "Space", 51: "⌫", 117: "⌦", 53: "⎋",
        123: "←", 124: "→", 125: "↓", 126: "↑",
        115: "↖", 119: "↘", 116: "⇞", 121: "⇟", 114: "Help",
        122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6", 98: "F7", 100: "F8",
        101: "F9", 109: "F10", 103: "F11", 111: "F12", 105: "F13", 107: "F14", 113: "F15",
        106: "F16", 64: "F17", 79: "F18", 80: "F19", 90: "F20",
    ]

    static let spaceKeyCode = 49

    /// Whether a press with these modifiers could ever be logged. Checked before the key's
    /// character is even looked up, so plain typing is dropped without being read.
    static func mightLog(_ modifiers: Modifiers) -> Bool {
        !modifiers.isDisjoint(with: [.command, .control, .option])
    }

    /// - Parameters:
    ///   - keyCode: macOS virtual key code.
    ///   - character: what the key types with no modifiers held (e.g. "d" for the D key on
    ///     a US layout), used for keys that aren't in `specialKeys`.
    static func label(modifiers: Modifiers, keyCode: Int, character: String?) -> String? {
        guard mightLog(modifiers) else { return nil }

        // ⌥ without ⌘/⌃ on a key that types (letters, digits, symbols, Space → a non-breaking
        // space) produces a character: that's text, not a shortcut.
        let typesText = specialKeys[keyCode] == nil || keyCode == spaceKeyCode
        if typesText && modifiers.isDisjoint(with: [.command, .control]) { return nil }

        let key: String
        if let special = specialKeys[keyCode] {
            key = special
        } else {
            guard let character, let printable = printableKey(character) else { return nil }
            key = printable
        }

        // Apple's order: ⌃ ⌥ ⇧ ⌘.
        var label = ""
        if modifiers.contains(.control) { label += "⌃" }
        if modifiers.contains(.option) { label += "⌥" }
        if modifiers.contains(.shift) { label += "⇧" }
        if modifiers.contains(.command) { label += "⌘" }
        return label + key
    }

    /// One visible character, upper-cased ("d" → "D"), or nil for control characters.
    static func printableKey(_ character: String) -> String? {
        let trimmed = character.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count == 1, let scalar = trimmed.unicodeScalars.first,
              scalar.value >= 0x21, !(0x7F...0x9F).contains(scalar.value),
              !(0xF700...0xF8FF).contains(scalar.value) // AppKit's private-use function-key range
        else { return nil }
        return trimmed.uppercased()
    }
}
