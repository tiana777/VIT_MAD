import React from "react";
import "./globals.css";
import { AppShell } from "../components/AppShell";
import { CompanyProvider } from "../context/CompanyContext";
import { DateTravailProvider } from "../context/DateTravailContext";
import { PermissionsProvider } from "../context/PermissionsContext";

export const metadata = {
  title: process.env.NEXT_PUBLIC_COMPANY_NAME || "VIT MAD",
  description: "Transport Management System pour Grand Tanà & Madagascar",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr">
      <body>
        <CompanyProvider>
          <DateTravailProvider>
            <PermissionsProvider>
              <AppShell>{children}</AppShell>
            </PermissionsProvider>
          </DateTravailProvider>
        </CompanyProvider>
      </body>
    </html>
  );
}
