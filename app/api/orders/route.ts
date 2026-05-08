import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { sendOrderNotification } from "@/lib/gmail";

import { setDefaultResultOrder } from "dns";
setDefaultResultOrder("ipv4first");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, address, email, phone, items, delivery } = body;

    if (!name || !address || !email || !phone) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const safeName = typeof name === "string" ? name.slice(0, 200) : "";
    const safeAddress = typeof address === "string" ? address.slice(0, 500) : "";
    const safeEmail = typeof email === "string" ? email.slice(0, 254) : "";
    const safePhone = typeof phone === "string" ? phone.slice(0, 30) : "";
    const safeItems = Array.isArray(items) ? items.slice(0, 20) : [];
    const safeDelivery = typeof delivery === "string" ? delivery.slice(0, 2000) : "";

    if (!safeName || !safeAddress || !safeEmail || !safePhone) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const result = await pool.query(
      `INSERT INTO orders (name, address, email, phone, items, delivery_notes)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       RETURNING id, created_at`,
      [safeName, safeAddress, safeEmail, safePhone, JSON.stringify(safeItems), safeDelivery]
    );

    const orderId = result.rows[0].id;

    try {
      await sendOrderNotification({
        name: safeName, address: safeAddress, email: safeEmail, phone: safePhone,
        items: safeItems,
        delivery: safeDelivery,
        orderId
      });
    } catch (emailErr) {
      console.error("Email notification failed (order still saved):", emailErr);
    }

    return NextResponse.json({ success: true, orderId });
  } catch (err) {
    console.error("Order submission error:", err);
    return NextResponse.json({ error: "Failed to submit order" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const adminKey = process.env.ADMIN_KEY;
  const authHeader = req.headers.get("authorization");
  if (!adminKey || !authHeader || authHeader !== `Bearer ${adminKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await pool.query(
      "SELECT * FROM orders ORDER BY created_at DESC"
    );
    const orders = result.rows.map((row) => ({
      ...row,
      items: typeof row.items === "string" ? JSON.parse(row.items) : row.items
    }));
    return NextResponse.json({ orders });
  } catch (err) {
    console.error("Fetch orders error:", err);
    return NextResponse.json({ error: "Failed to fetch orders" }, { status: 500 });
  }
}
