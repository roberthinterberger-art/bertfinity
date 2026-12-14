-- Bertfinity: Sperren und Stufen IM Plugin (nicht nur im MCP-Server).
--
-- Warum hier: Der Server läuft unter dem Benutzerkonto, und jedes Programm mit
-- dem Token kann das Plugin direkt ansprechen. Darum entscheidet das Plugin
-- selbst, was es ausführt:
--   1. Gefährliche Aktionen gibt es gar nicht (aus DISPATCH entfernt).
--   2. Lesen geht immer. Alles andere nur, wenn
--      a) Bertfinity die Stufe „aendern“ in stufe.txt (im Plugin-Ordner) gesetzt hat,
--      b) Bertfinity für den geöffneten Katalog eine Sicherung eingetragen hat, die es gibt und die in
--         <Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/ liegt und auf .lrcat endet, und
--      c) der Mensch in Lightroom einmal je Lightroom-Sitzung und Freigabe „Erlauben“ geklickt hat.
--   3. Löschen (DELETE_ACTIONS) zusätzlich nur mit Stufe „loeschen“ und einer Bestätigung in
--      Lightroom für genau diesen Aufruf (gleiche Aktion, gleiche Parameter, höchstens 5 Minuten alt).
--      Dateien auf der Festplatte löscht keine dieser Aktionen, nur Einträge im Katalog.
--   4. Exporte nur nach ~/Pictures/Bertfinity Export (Unterordner nur als einfacher Name).
-- stufe.txt schreibt nur Bertfinity; ändert jemand sie, stellt Bertfinity sie wieder her.
-- Der Dialog in Lightroom (Punkt c) lässt sich nicht über Dateien umgehen.

local LrApplication = import 'LrApplication'
local LrDialogs = import 'LrDialogs'
local LrFileUtils = import 'LrFileUtils'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local Guard = {}

-- Eine Sicherung zählt nur, wenn sie so liegt, wie Bertfinity sie anlegt:
-- <Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/<Name>.lrcat, als Datei vorhanden.
local function backupValid(catalogPath, backup)
    if type(backup) ~= "string" or backup == "" then return false end
    if backup:find("/../", 1, true) or backup:find("/./", 1, true) then return false end
    if not backup:lower():match("%.lrcat$") then return false end
    local dir = LrPathUtils.parent(backup)
    if not dir then return false end
    if not LrPathUtils.leafName(dir):match("^Bertfinity%-Sicherung%-%d%d%d%d%-%d%d%-%d%d$") then return false end
    if LrPathUtils.parent(dir) ~= LrPathUtils.parent(catalogPath) then return false end
    return LrFileUtils.exists(backup) == "file"
end

-- Nur diese Aktionen lesen. Jede andere gilt als Änderung (auch künftige).
local READ_ACTIONS = {
    ping = true,
    search_photos = true,
    get_selected_photos = true,
    get_photo_metadata = true,
    get_photo_preview = true,
    get_photo_previews = true,
    find_duplicate_groups = true,
    get_photo_stats = true,
    get_ai_metadata = true,
    list_folders = true,
    get_folder_photos = true,
    list_collections = true,
    get_collection_photos = true,
    list_keywords = true,
    list_export_presets = true,
    summarize_develop_settings = true,
    list_develop_presets = true,
    get_develop_preset = true,
    compare_develop_presets = true,
    get_lens_blur = true,
    list_develop_snapshots = true,
    list_spots = true,
    list_masks = true,
    get_mask = true,
}
Guard.READ_ACTIONS = READ_ACTIONS

function Guard.isRead(action)
    return READ_ACTIONS[action] == true
end

local function trim(s)
    return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end

-- stufe.txt: Zeilen „stufe=lesen|aendern“, „freigabe=<zufall>“ und je gesicherten
-- Katalog „sicherung=<katalog.lrcat>|<sicherungsdatei>“. Fehlt sie: lesen.
local function readStufe()
    local result = { stufe = "lesen", freigabe = nil, sicherungen = {} }
    local ok, path = pcall(function() return LrPathUtils.child(_PLUGIN.path, "stufe.txt") end)
    if not ok or not path then return result end
    local fh = io.open(path, "r")
    if not fh then return result end
    local content = fh:read("*a") or ""
    fh:close()
    for line in content:gmatch("[^\r\n]+") do
        local key, value = line:match("^%s*([%a]+)%s*=%s*(.-)%s*$")
        if key == "stufe" and (value == "lesen" or value == "aendern" or value == "loeschen") then
            result.stufe = value
        elseif key == "freigabe" and value ~= "" then
            result.freigabe = value
        elseif key == "sicherung" then
            local catalog, backup = value:match("^(.-)|(.+)$")
            if catalog and backup then result.sicherungen[trim(catalog)] = trim(backup) end
        end
    end
    return result
end

-- Bestätigung durch den Menschen: gilt für eine Freigabe (Bertfinity würfelt sie bei
-- jedem Einschalten von „Ändern“ neu) und einen Katalog, bis Lightroom beendet wird.
local confirmed = { freigabe = nil, catalog = nil }
local asking = false

local function askUser(freigabe, catalogPath)
    if asking then return end
    asking = true
    LrTasks.startAsyncTask(function()
        local ok, answer = LrTasks.pcall(function()
            return LrDialogs.confirm(
                "Bertfinity möchte Änderungen in diesem Katalog machen",
                "Claude in Bertfinity hat eine Änderung angefragt (zum Beispiel Bewertung, Stichwörter oder Entwicklung). "
                    .. "Bertfinity hat den Katalog vorher gesichert. Vor jedem Löschen fragt Lightroom dich noch einmal einzeln.\n\n"
                    .. "Erlauben gilt, bis du Lightroom Classic beendest oder in Bertfinity „Ändern erlauben“ ausschaltest.\n\n"
                    .. "Katalog: " .. tostring(catalogPath),
                "Erlauben",
                "Nicht erlauben")
        end)
        if ok and answer == "ok" then
            confirmed.freigabe = freigabe
            confirmed.catalog = catalogPath
        end
        asking = false
    end)
end

-- Gibt nil zurück, wenn die Änderung laufen darf, sonst den Grund (für Claude, Englisch
-- wie die übrigen Fehlermeldungen des Plugins, mit deutschem Satz für den Nutzer).
function Guard.checkWrite(action)
    local st = readStufe()
    if (st.stufe ~= "aendern" and st.stufe ~= "loeschen") or not st.freigabe then
        confirmed.freigabe = nil
        confirmed.catalog = nil
        return "Refused by Bertfinity: Lightroom access is set to read only (\"Lesen\"). "
            .. "Do not try to work around this. Suggest the change as a develop preset or as steps instead, "
            .. "or tell the user: In Bertfinity, Menü Bertfinity > Lightroom Classic verbinden > „Ändern erlauben“."
    end
    local catalogPath
    local okCatalog = pcall(function() catalogPath = LrApplication.activeCatalog():getPath() end)
    if not okCatalog or type(catalogPath) ~= "string" then
        return "Refused by Bertfinity: could not determine the open catalog."
    end
    local backup = st.sicherungen[catalogPath]
    if not backupValid(catalogPath, backup) then
        return "Refused by Bertfinity: this catalog has no backup made by Bertfinity yet (" .. catalogPath .. "). "
            .. "Tell the user: Quit Lightroom Classic, then in Bertfinity switch „Ändern erlauben“ off and on again; Bertfinity backs up the catalog first."
    end
    if confirmed.freigabe ~= st.freigabe or confirmed.catalog ~= catalogPath then
        askUser(st.freigabe, catalogPath)
        return "Waiting for the user: Lightroom Classic now asks whether Bertfinity may change this catalog. "
            .. "Tell the user to answer the dialog in Lightroom Classic, then retry this call once. Nothing was changed."
    end
    return nil
end

-- ---------- Löschen: eigene Stufe und Rückfrage je Aufruf ----------

-- Diese Aktionen löschen oder verwerfen etwas im Katalog. Keine davon löscht Dateien auf der Festplatte.
local DELETE_ACTIONS = {
    remove_photos_from_catalog = true,
    delete_collection = true,
    remove_keyword_subtree = true,
    delete_develop_snapshot = true,
    delete_masks = true,
    delete_spot = true,
    reset_develop_adjustments = true,
    undo_last_step = true,
}
Guard.DELETE_ACTIONS = DELETE_ACTIONS

function Guard.isDelete(action)
    return DELETE_ACTIONS[action] == true
end

-- Gleiche Parameter ergeben denselben Text, egal in welcher Reihenfolge die Schlüssel kommen.
local function canon(v, depth)
    depth = depth or 0
    if depth > 8 then error("parameters are nested too deeply") end
    local t = type(v)
    if t == "table" then
        local keys = {}
        for k in pairs(v) do keys[#keys + 1] = k end
        table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
        local parts = {}
        for _, k in ipairs(keys) do
            parts[#parts + 1] = string.format("%q", type(k) .. ":" .. tostring(k)) .. "=" .. canon(v[k], depth + 1)
        end
        return "{" .. table.concat(parts, ",") .. "}"
    elseif t == "string" then
        return string.format("%q", v)
    end
    return tostring(v)
end

local function short(s, max)
    s = tostring(s or ""):gsub("[%z\1-\31]", " ")
    max = max or 120
    if #s > max then s = s:sub(1, max) .. "…" end
    return s
end

-- Liste der Fotos für den Dialog: Dateiname (Kopiename), höchstens 12 Zeilen.
local function photoLines(ids)
    if type(ids) ~= "table" then return "" end
    local lines = {}
    local ok = LrTasks.pcall(function()
        local PhotoLookup = require 'PhotoLookup'
        local catalog = LrApplication.activeCatalog()
        local resolved = PhotoLookup.resolveMany(catalog, ids)
        for i, entry in ipairs(resolved) do
            if i > 12 then
                lines[#lines + 1] = "… und " .. (#resolved - 12) .. " weitere"
                break
            end
            local name = "nicht gefunden"
            if entry.photo then
                name = entry.photo:getFormattedMetadata("fileName") or "?"
                local copy = entry.photo:getFormattedMetadata("copyName")
                if copy and copy ~= "" then name = name .. " (" .. copy .. ")" end
            end
            lines[#lines + 1] = "• " .. short(name, 80) .. "  [ID " .. short(entry.id, 40) .. "]"
        end
    end)
    if not ok or #lines == 0 then
        for i, id in ipairs(ids) do
            if i > 12 then lines[#lines + 1] = "… und " .. (#ids - 12) .. " weitere" break end
            lines[#lines + 1] = "• ID " .. short(id, 40)
        end
    end
    return table.concat(lines, "\n")
end

local function onePhoto(id)
    if id == nil then return "" end
    return "\nFoto:\n" .. photoLines({ id })
end

local function describeDelete(action, p)
    p = type(p) == "table" and p or {}
    if action == "remove_photos_from_catalog" then
        return "Fotos aus dem Katalog entfernen",
            "Die Bilddateien bleiben auf der Festplatte. Bearbeitungen, Stichwörter und Bewertungen dieser Fotos im Katalog gehen verloren, virtuelle Kopien sind danach ganz weg.\n\n"
            .. photoLines(p.photo_ids)
    elseif action == "delete_collection" then
        return "Sammlung löschen",
            "Sammlung: " .. short(p.collection_name) .. "\n\nDie Fotos bleiben im Katalog."
    elseif action == "remove_keyword_subtree" then
        local wo = p.catalog_wide == true and "von ALLEN Fotos im Katalog"
            or ("von diesen Fotos:\n" .. photoLines(p.photo_ids))
        return "Stichwort entfernen",
            "Stichwort „" .. short(p.parent) .. "“ samt Unterbegriffen " .. wo
    elseif action == "delete_develop_snapshot" then
        return "Schnappschuss löschen", "Schnappschuss-ID: " .. short(p.snapshot_id) .. onePhoto(p.photo_id)
    elseif action == "delete_masks" then
        if p.photo_ids ~= nil then
            return "Leere Masken entfernen", "Masken ohne Inhalt von diesen Fotos:\n" .. photoLines(p.photo_ids)
        end
        local was = p.all == true and "alle Masken"
            or (type(p.mask_ids) == "table" and (#p.mask_ids .. " Maske(n)"))
            or (type(p.tool_ids) == "table" and (#p.tool_ids .. " Teil(e) von Masken"))
            or "Masken"
        return "Masken löschen", "Löschen: " .. was .. onePhoto(p.photo_id)
    elseif action == "delete_spot" then
        return "Bereichsreparatur löschen", "Reparatur Nr. " .. short(p.index) .. onePhoto(p.photo_id)
    elseif action == "reset_develop_adjustments" then
        return "Entwicklung zurücksetzen",
            "Alle Entwicklungs-Einstellungen dieser Fotos werden zurückgesetzt, auch Freistellen und Masken. Über das Protokoll in Lightroom lässt es sich zurückholen.\n\n"
            .. photoLines(p.photo_ids)
    elseif action == "undo_last_step" then
        return "Letzten Schritt rückgängig machen",
            "Wie ⌘Z in Lightroom. Welcher Schritt das ist, kann Bertfinity hier nicht anzeigen. "
            .. "Achtung: Das kann auch ein Schritt sein, den du selbst gemacht hast. Die Zustimmung gilt nur 30 Sekunden."
    end
    return "Löschen", tostring(action)
end

-- Antworten je Aufruf: [Kennung] = { state = "asking" | "ok" | "no" | "error", at = Zeit, writes = Zähler }.
-- Ein „Löschen“ gilt nur einmal, nur für genau diesen Aufruf, höchstens 5 Minuten (Rückgängig: 30 Sekunden)
-- und nur, solange seit der Frage keine andere Änderung über die Fotobrücke lief.
local APPROVAL_SECONDS = 300
local UNDO_APPROVAL_SECONDS = 30
local deleteAsks = {}
local deleteAsking = false
local writeCount = 0

-- PluginInfoProvider ruft das auf, bevor eine erlaubte Änderung (auch ein Löschen) ausgeführt wird.
function Guard.noteWrite()
    writeCount = writeCount + 1
end

local function askDelete(sig, action, params, catalogPath)
    deleteAsking = true
    deleteAsks[sig] = { state = "asking", at = os.time(), writes = writeCount }
    LrTasks.startAsyncTask(function()
        local ok, answer = LrTasks.pcall(function()
            local title, detail = describeDelete(action, params)
            -- „Nicht löschen“ ist der Standard-Knopf (Return); nur der eigene Knopf „Löschen“ stimmt zu.
            return LrDialogs.confirm(
                "Bertfinity möchte löschen: " .. title,
                detail .. "\n\nKatalog: " .. tostring(catalogPath)
                    .. "\n\nNur „Löschen“ führt es aus, und nur dieses eine Mal.",
                "Nicht löschen",
                "Abbrechen",
                "Löschen")
        end)
        local state = not ok and "error" or (answer == "other" and "ok" or "no")
        deleteAsks[sig] = { state = state, at = os.time(), writes = deleteAsks[sig] and deleteAsks[sig].writes or writeCount }
        deleteAsking = false
    end)
end

-- Nach Guard.checkWrite aufrufen. Gibt nil zurück, wenn genau dieser Aufruf löschen darf.
function Guard.checkDelete(action, params)
    local st = readStufe()
    if st.stufe ~= "loeschen" or not st.freigabe then
        deleteAsks = {}
        return "Refused by Bertfinity: deleting in Lightroom is not switched on. Nothing was deleted. "
            .. "Tell the user: In Bertfinity, Menü Bertfinity > Lightroom Classic verbinden > „Löschen erlauben“, then open a new tab."
    end
    local catalogPath
    local okCatalog = pcall(function() catalogPath = LrApplication.activeCatalog():getPath() end)
    if not okCatalog or type(catalogPath) ~= "string" then
        return "Refused by Bertfinity: could not determine the open catalog."
    end
    local now = os.time()
    for key, entry in pairs(deleteAsks) do
        if entry.state ~= "asking" and now - entry.at > APPROVAL_SECONDS then deleteAsks[key] = nil end
    end
    local sig = action .. "\n" .. canon(params) .. "\n" .. st.freigabe .. "\n" .. catalogPath
    local entry = deleteAsks[sig]
    if entry and entry.state == "ok" then
        local limit = action == "undo_last_step" and UNDO_APPROVAL_SECONDS or APPROVAL_SECONDS
        if entry.writes == writeCount and now - entry.at <= limit then
            deleteAsks[sig] = nil
            return nil
        end
        deleteAsks[sig] = nil
        entry = nil -- veraltet (Zeit um oder inzwischen andere Änderungen): neu fragen
    elseif entry and entry.state == "no" then
        deleteAsks[sig] = nil
        return "The user clicked „Nicht löschen“ in Lightroom Classic. Nothing was deleted. Do not retry unless the user asks again."
    elseif entry and entry.state == "error" then
        deleteAsks[sig] = nil
        return "Lightroom Classic could not show the confirmation dialog. Nothing was deleted. Tell the user; retry once later if they want."
    elseif entry and entry.state == "asking" then
        return "Still waiting for the user to answer the dialog in Lightroom Classic. Nothing was deleted yet. "
            .. "Retry this identical call once after the user answered."
    end
    if deleteAsking then
        return "Another deletion is waiting for confirmation in Lightroom Classic. Nothing was deleted. "
            .. "Wait until the user answered that dialog, then retry."
    end
    askDelete(sig, action, params, catalogPath)
    return "Waiting for the user: Lightroom Classic now shows what will be deleted and asks for confirmation. "
        .. "Tell the user to answer the dialog in Lightroom Classic, then retry this identical call once (same parameters). Nothing was deleted yet."
end

-- ---------- Export nur in einen festen Ordner ----------

local EXPORT_FOLDER_NAME = "Bertfinity Export"

function Guard.exportRoot()
    return LrPathUtils.child(LrPathUtils.getStandardFilePath("pictures"), EXPORT_FOLDER_NAME)
end

-- sub: nil oder ein einfacher Ordnername (kein Pfad). Gibt den Zielordner zurück und legt ihn an.
function Guard.exportFolder(sub, argName)
    argName = argName or "destination"
    local root = Guard.exportRoot()
    local folder = root
    if sub ~= nil then
        if type(sub) ~= "string" then error(argName .. " must be a folder name") end
        local name = trim(sub)
        -- Älteres Verhalten der Werkzeuge: voller Pfad genau auf den Export-Ordner ist erlaubt.
        if name == root or name == root .. "/" then name = "" end
        if name ~= "" then
            if #name > 80 or name:find("[/\\:%z\1-\31]") or name == "." or name == ".." or name:sub(1, 1) == "." or name:sub(1, 1) == "~" then
                error(argName .. " must be a simple subfolder name inside ~/Pictures/" .. EXPORT_FOLDER_NAME
                    .. " (Bertfinity allows exports only there)")
            end
            folder = LrPathUtils.child(root, name)
        end
    end
    local existing = LrFileUtils.exists(folder)
    if existing == false then
        LrFileUtils.createAllDirectories(folder)
        existing = LrFileUtils.exists(folder)
    end
    if existing ~= "directory" then
        error("could not create export folder: " .. folder)
    end
    return folder
end

return Guard
