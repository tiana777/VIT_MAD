"use client";

import React, { useMemo, useState } from "react";

/** Types de véhicule proposés par défaut. */
export const DEFAULT_VEHICLE_TYPES = ["MOTO", "VELO"];

const NOUVEAU = "__NOUVEAU__";

interface VehicleTypeSelectProps {
  value: string;
  onChange: (value: string) => void;
  /** Types déjà utilisés par les livreurs existants : proposés dans la liste. */
  knownTypes?: string[];
  className?: string;
  dataCy?: string;
}

/**
 * Liste MOTO / VELO + types déjà utilisés, avec « + Nouveau type… » pour en saisir un autre.
 * Le nouveau type est enregistré tel quel sur le livreur (en majuscules) puis réapparaît
 * automatiquement dans la liste, puisqu'il fait alors partie des types connus.
 */
export function VehicleTypeSelect({ value, onChange, knownTypes = [], className, dataCy }: VehicleTypeSelectProps) {
  const options = useMemo(() => {
    const liste = [...DEFAULT_VEHICLE_TYPES];
    for (const t of knownTypes) {
      const v = (t || "").trim();
      if (v && !liste.includes(v)) liste.push(v);
    }
    return liste;
  }, [knownTypes]);

  const [saisieLibre, setSaisieLibre] = useState(false);
  const valeurHorsListe = !!value && !options.includes(value);

  return (
    <div className="space-y-1.5">
      <select
        data-cy={dataCy}
        value={saisieLibre ? NOUVEAU : value}
        onChange={(e) => {
          if (e.target.value === NOUVEAU) {
            setSaisieLibre(true);
            onChange("");
          } else {
            setSaisieLibre(false);
            onChange(e.target.value);
          }
        }}
        className={className}
      >
        {valeurHorsListe && !saisieLibre && <option value={value}>{value}</option>}
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
        <option value={NOUVEAU}>+ Nouveau type…</option>
      </select>
      {saisieLibre && (
        <input
          type="text"
          autoFocus
          required
          data-cy={dataCy ? `${dataCy}-new` : undefined}
          placeholder="Ex : VOITURE, CAMIONNETTE…"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className={className}
        />
      )}
    </div>
  );
}
