"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/shared/action-button";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { formatDuration } from "@/lib/time";
import { deleteServiceAction, setServiceActiveAction } from "../actions";
import { ENGAGEMENT_LABELS, formatRate } from "../labels";
import type { MyService, ServiceCategory } from "../queries";
import { ServiceForm } from "./service-form";

/**
 * The provider's services with edit / pause / delete. `offerable` lists the
 * category ids the provider may currently publish; others show why not.
 */
export function ServiceList({
  services,
  categories,
  offerable,
}: {
  services: readonly MyService[];
  categories: readonly ServiceCategory[];
  offerable: readonly number[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  if (!services.length) {
    return (
      <EmptyState title="No services yet">
        Add what you offer and your rates. Customers can only book services listed here.
      </EmptyState>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {services.map((s) => {
        const blocked = !offerable.includes(s.categoryId);
        return (
          <li key={s.id}>
            <Card>
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex flex-col gap-1">
                  <CardTitle className="text-base">{s.title}</CardTitle>
                  <CardDescription>
                    {s.categoryName} · {ENGAGEMENT_LABELS[s.engagementType]}
                    {s.sessionMinutes ? ` · ${formatDuration(s.sessionMinutes)} each` : ""}
                  </CardDescription>
                  <p className="font-semibold">{formatRate(s.pricePkr, s.pricingUnit, s.packageSessions)}</p>
                  {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {blocked ? (
                    <Badge variant="destructive">Hidden: verification needed</Badge>
                  ) : s.isActive ? (
                    <Badge>Visible to customers</Badge>
                  ) : (
                    <Badge variant="secondary">Paused</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {editing === s.id ? (
                  <ServiceForm categories={categories} service={s} onDone={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditing(s.id)}>
                      Edit
                    </Button>
                    <ActionButton
                      size="sm"
                      variant="outline"
                      action={setServiceActiveAction.bind(null, s.id, !s.isActive)}
                      success={s.isActive ? "Service paused." : "Service resumed."}
                    >
                      {s.isActive ? "Pause" : "Resume"}
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="destructive"
                      action={deleteServiceAction.bind(null, s.id)}
                      confirm={`Delete “${s.title}”?`}
                      success="Service deleted."
                    >
                      Delete
                    </ActionButton>
                  </div>
                )}
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
