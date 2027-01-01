const { describeCoord, getNearbyMapLocations } = require("../map-data");

const BUSINESS_TYPES = new Set([
  "Medical",
  "CommunityServices",
  "RestaurantsAndEntertainment",
  "RetailAndCommercial"
]);

const BUSINESS_TYPE_LABELS = Object.freeze({
  Medical: "serviços médicos",
  CommunityServices: "serviços comunitários",
  RestaurantsAndEntertainment: "alimentação e lazer",
  RetailAndCommercial: "varejo e comércio",
  Residential: "residência"
});

function safeText(value, maxLength = 180) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maxLength);
}

function enrichWorldTelemetry(rawTelemetry) {
  if (!rawTelemetry || typeof rawTelemetry !== "object") return null;
  const raw = { ...rawTelemetry };
  const loc = raw.location && typeof raw.location === "object" ? { ...raw.location } : {};
  const center = raw.center && typeof raw.center === "object" ? raw.center : {};
  const x = Number(loc.x ?? center.x);
  const y = Number(loc.y ?? center.y);
  const z = Number(loc.z ?? center.z ?? 0);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ...raw, location: loc };

  const mapLocation = describeCoord(x, y, z);
  const locations = getNearbyMapLocations(x, y, 650, 50);
  const nearbyBusinesses = locations
    .filter((entry) => BUSINESS_TYPES.has(String(entry.type || "")))
    .slice(0, 10)
    .map((entry) => ({
      type: entry.type,
      typeLabel: BUSINESS_TYPE_LABELS[entry.type] || "comércio/serviço",
      distance: entry.distance,
      town: entry.town || mapLocation.town,
      street: entry.street || mapLocation.street,
      x: entry.x,
      y: entry.y,
      w: entry.w,
      h: entry.h
    }));

  const mappedBuildingType = mapLocation.buildingType || "";
  const rawBuildingType = safeText(loc.buildingType, 100);
  const rawKind = safeText(loc.kind, 60);
  const resolvedKind = rawKind || (mappedBuildingType === "Residência"
    ? "residential"
    : (mappedBuildingType === "Comércio / Serviço" ? "business" : "outdoor"));
  const currentMapEntry = locations.find((entry) => entry.distance === 0);
  const detailedBuildingType = currentMapEntry
    ? (BUSINESS_TYPE_LABELS[currentMapEntry.type] || currentMapEntry.type)
    : mappedBuildingType;

  return {
    ...raw,
    location: {
      ...loc,
      kind: resolvedKind,
      name: safeText(loc.name || (currentMapEntry ? "Estrutura identificada no mapa" : mapLocation.buildingLabel), 140),
      buildingType: rawBuildingType || detailedBuildingType,
      mapBuildingType: mappedBuildingType,
      roomName: safeText(loc.roomName || mapLocation.roomName, 100),
      buildingLabel: mapLocation.buildingLabel,
      town: safeText(loc.town || mapLocation.town, 100),
      street: safeText(loc.street || mapLocation.street, 140),
      x: Math.round(x),
      y: Math.round(y),
      z: Math.round(z)
    },
    nearbyBusinesses
  };
}

function summarizeWorldTelemetry(telemetry) {
  const data = enrichWorldTelemetry(telemetry);
  if (!data) return "";
  const lines = [];
  const location = data.location || {};
  const locName = safeText(location.name || location.buildingLabel || "Área sem identificação", 140);
  const townStreet = [safeText(location.town, 70), safeText(location.street, 100)].filter(Boolean).join(" · ");
  lines.push(`Local atual: ${locName}${location.buildingType ? ` (${safeText(location.buildingType, 80)})` : ""}${townStreet ? `, ${townStreet}` : ""}.`);

  const zombies = data.zombies || {};
  const zombieSummary = safeText(zombies.summary, 240);
  if (zombieSummary || Number(zombies.nearby) > 0 || Number(zombies.pursuing) > 0) {
    lines.push(`Zumbis: ${zombieSummary || `${Number(zombies.nearby) || 0} próximos`}; ${Number(zombies.pursuing) || 0} perseguindo; ${Number(zombies.nearbyWithoutTarget) || 0} próximos sem detectar o grupo.`);
  }

  const objects = Array.isArray(data.objects) ? data.objects.slice(0, 18).map((item) => {
    if (typeof item === "string") return safeText(item, 80);
    return safeText(item?.name || item?.type || item?.label || "objeto", 80);
  }).filter(Boolean) : [];
  if (objects.length) lines.push(`Objetos e itens próximos: ${objects.join(", ")}.`);

  const nearbyNpcs = Array.isArray(data.nearbyNpcs) ? data.nearbyNpcs : [];
  const npcNames = nearbyNpcs.map((npc) => safeText(npc?.fullname || npc?.name || npc?.id, 70)).filter(Boolean);
  const totalNpcs = Number.isFinite(Number(data.nearbyNpcCount)) ? Number(data.nearbyNpcCount) : nearbyNpcs.length;
  lines.push(`NPCs próximos: ${totalNpcs}${npcNames.length ? ` (${npcNames.slice(0, 12).join(", ")})` : ""}.`);
  const groupMembers = Array.isArray(data.groupMembers) ? data.groupMembers : [];
  const groupNames = groupMembers.map((member) => safeText(member?.fullname || member?.name || member?.id, 70)).filter(Boolean);
  const groupCount = Number.isFinite(Number(data.groupCount)) ? Number(data.groupCount) : groupMembers.length;
  if (groupCount > 0) lines.push(`Pessoas no grupo observado: ${groupCount}${groupNames.length ? ` (${groupNames.slice(0, 12).join(", ")})` : ""}.`);

  const vehicles = Array.isArray(data.vehicles) ? data.vehicles.slice(0, 8) : [];
  if (vehicles.length) {
    const formatted = vehicles.map((vehicle) => {
      const name = safeText(vehicle?.name || vehicle?.type || "veículo", 80);
      const fuel = Number.isFinite(Number(vehicle?.fuelPct)) ? `${Math.round(Number(vehicle.fuelPct))}% de combustível` : "combustível desconhecido";
      const condition = Number.isFinite(Number(vehicle?.conditionPct)) ? `${Math.round(Number(vehicle.conditionPct))}% de condição` : "condição desconhecida";
      const status = vehicle?.drivable === true ? "funcional" : (vehicle?.drivable === false ? "não funcional" : "estado desconhecido");
      const ownership = safeText(vehicle?.ownership, 40);
      return `${name}: ${status}, ${fuel}, ${condition}${ownership ? `, ${ownership}` : ""}`;
    });
    lines.push(`Veículos próximos: ${formatted.join("; ")}.`);
  } else {
    lines.push("Veículos próximos: nenhum identificado.");
  }

  const businesses = Array.isArray(data.nearbyBusinesses) ? data.nearbyBusinesses : [];
  if (businesses.length) {
    const labels = businesses.slice(0, 8).map((entry) => {
      const label = safeText(entry.typeLabel || entry.type || "comércio/serviço", 60);
      const street = safeText(entry.street, 80);
      const distance = Number(entry.distance);
      const distanceLabel = Number.isFinite(distance) ? `${distance} m` : "perto";
      return `${label}${street ? ` na ${street}` : ""} (${distanceLabel})`;
    });
    lines.push(`Comércios/serviços próximos conforme o mapa: ${labels.join("; ")}.`);
  }

  const sourceAreas = Array.isArray(data.visitedAreas) ? data.visitedAreas : [];
  const bases = sourceAreas.filter((area) => area?.isBase === true);
  const familiarAreas = sourceAreas.filter((area) => area?.isBase !== true).slice(0, 8);
  const familiarity = [...bases, ...familiarAreas];
  if (familiarity.length) {
    const areas = familiarity.map((area) => {
      const name = safeText(area?.name || area?.areaId || "área", 70);
      const score = Number(area?.familiarity);
      const familiarityLabel = Number.isFinite(score) ? `${Math.round(score * 100)}% familiar` : `${Number(area?.visitCount) || 0} visitas`;
      const evidence = area?.evidence && typeof area.evidence === "object" ? area.evidence : {};
      const baseSignals = area?.isBase === true
        ? `, base provável, ${Number(area?.visitCount) || 0} visitas, sinais de ${Number(evidence.playerBuilt) || 0} construções, ${Number(evidence.stockedContainers) || 0} containers com itens e ${Number(evidence.groundItems) || 0} itens no chão`
        : "";
      return `${name} (${familiarityLabel}${baseSignals})`;
    });
    lines.push(`Locais conhecidos pelo NPC: ${areas.join("; ")}.`);
  }
  return lines.join("\n");
}

module.exports = { enrichWorldTelemetry, summarizeWorldTelemetry, BUSINESS_TYPE_LABELS };
