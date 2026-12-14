"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { getTodayDateString } from "@/lib/date";

/**
 * Date de travail commune à toutes les pages (choisie dans la barre du haut).
 * Elle filtre les colis affichés et sert de date de réception à la création (réception, import, scan).
 * Gardée au rechargement ; repart sur aujourd'hui le lendemain pour ne pas travailler sur une date oubliée.
 */
const CLE = "tms_date_travail";

interface DateTravailContextType {
  dateTravail: string;
  setDateTravail: (date: string) => void;
}

const DateTravailContext = createContext<DateTravailContextType>({
  dateTravail: getTodayDateString(),
  setDateTravail: () => {},
});

export function DateTravailProvider({ children }: { children: React.ReactNode }) {
  const [dateTravail, setDate] = useState<string>(getTodayDateString);

  useEffect(() => {
    try {
      const memo = JSON.parse(localStorage.getItem(CLE) || "null");
      if (memo && memo.choisieLe === getTodayDateString() && /^\d{4}-\d{2}-\d{2}$/.test(memo.date)) {
        setDate(memo.date);
      }
    } catch {
      /* valeur illisible : on garde aujourd'hui */
    }
  }, []);

  const setDateTravail = useCallback((date: string) => {
    const valeur = date || getTodayDateString();
    setDate(valeur);
    try {
      localStorage.setItem(CLE, JSON.stringify({ date: valeur, choisieLe: getTodayDateString() }));
    } catch {
      /* stockage indisponible : la date reste valable pour la session */
    }
  }, []);

  return (
    <DateTravailContext.Provider value={{ dateTravail, setDateTravail }}>{children}</DateTravailContext.Provider>
  );
}

export function useDateTravail(): DateTravailContextType {
  return useContext(DateTravailContext);
}
