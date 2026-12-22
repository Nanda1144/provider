"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DashboardChartPoint, ServiceBreakdownPoint } from "@/types/api";

interface AnalyticsChartsProps {
  chartData: DashboardChartPoint[];
  serviceBreakdown: ServiceBreakdownPoint[];
}

export function AnalyticsCharts({ chartData, serviceBreakdown }: AnalyticsChartsProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Provider Monthly Quota Utilization</CardTitle>
          <CardDescription>
            Leads received vs. remaining monthly capacity across all 8 providers
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#475569" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: "8px",
                    borderColor: "#CBD5E1",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="received" name="Leads Received" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="remaining" name="Remaining Quota" fill="#93C5FD" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Leads by Service Type</CardTitle>
          <CardDescription>Distribution of customer enquiries per service</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={serviceBreakdown}
                layout="vertical"
                margin={{ top: 10, right: 16, left: 10, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                <YAxis
                  type="category"
                  dataKey="service"
                  width={80}
                  tick={{ fontSize: 12, fill: "#475569" }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: "8px",
                    borderColor: "#CBD5E1",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="count" name="Enquiries" fill="#2563EB" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
