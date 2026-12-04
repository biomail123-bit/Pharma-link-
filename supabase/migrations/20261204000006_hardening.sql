-- A complaint about an order must name that order's pharmacy (not an arbitrary one).
drop policy if exists complaints_insert on public.complaints;
create policy complaints_insert on public.complaints for insert with check (
  customer_id = auth.uid() and status = 'open' and admin_notes is null and handled_by is null
  and (order_id is null or exists (
    select 1 from public.orders o
     where o.id = order_id and o.customer_id = auth.uid()
       and (complaints.pharmacy_id is null or complaints.pharmacy_id = o.pharmacy_id)
  ))
);
