"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getTodayDateString } from "@/lib/date";
import { installerSuiviRequetes, requetesEnCours, suivreRequetes } from "@/lib/requetesEnCours";

/**
 * Date de travail commune à toutes les pages (choisie dans la barre du haut).
 * Elle filtre les colis affichés et sert de date de réception à la création (réception, import, scan).
 * Gardée au rechargement ; repart sur aujourd'hui le lendemain pour ne pas travailler sur une date oubliée.
 */
const CLE = "tms_date_travail";

interface DateTravailContextType {
  dateTravail: string;
  setDateTravail: (date: string) => void;
  /** Vrai pendant le rechargement des données qui suit un changement de date. */
  chargementDate: boolean;
}

const DateTravailContext = createContext<DateTravailContextType>({
  dateTravail: getTodayDateString(),
  setDateTravail: () => {},
  chargementDate: false,
});

export function DateTravailProvider({ children }: { children: React.ReactNode }) {
  const [dateTravail, setDate] = useState<string>(getTodayDateString);
  const dateRef = useRef(dateTravail);
  dateRef.current = dateTravail;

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

  // Indicateur de chargement : affiché dès le changement de date, retiré quand les requêtes
  // lancées par la page pour la nouvelle date sont terminées (au moins 400 ms, au plus 20 s).
  const [chargementDate, setChargementDate] = useState(false);
  const [jeton, setJeton] = useState(0);

  useEffect(() => {
    installerSuiviRequetes();
  }, []);

  useEffect(() => {
    if (jeton === 0) return;
    const debut = Date.now();
    let fini = false;
    let attenteMin: ReturnType<typeof setTimeout> | undefined;
    const terminer = () => {
      if (fini) return;
      fini = true;
      attenteMin = setTimeout(() => setChargementDate(false), Math.max(0, 400 - (Date.now() - debut)));
    };
    let desabonner = () => {};
    // Laisse aux pages le temps de lancer leurs requêtes avant de surveiller qu'elles se terminent
    const demarrage = setTimeout(() => {
      if (requetesEnCours() === 0) return terminer();
      desabonner = suivreRequetes((n) => {
        if (n === 0) terminer();
      });
    }, 150);
    const securite = setTimeout(terminer, 20000);
    return () => {
      clearTimeout(demarrage);
      clearTimeout(securite);
      if (attenteMin) clearTimeout(attenteMin);
      desabonner();
    };
  }, [jeton]);

  const setDateTravail = useCallback((date: string) => {
    const valeur = date || getTodayDateString();
    if (dateRef.current !== valeur) {
      setChargementDate(true);
      setJeton((j) => j + 1);
    }
    dateRef.current = valeur;
    setDate(valeur);
    try {
      localStorage.setItem(CLE, JSON.stringify({ date: valeur, choisieLe: getTodayDateString() }));
    } catch {
      /* stockage indisponible : la date reste valable pour la session */
    }
  }, []);

  return (
    <DateTravailContext.Provider value={{ dateTravail, setDateTravail, chargementDate }}>{children}</DateTravailContext.Provider>
  );
}

export function useDateTravail(): DateTravailContextType {
  return useContext(DateTravailContext);
}
