import React, { useId } from 'react';
import { Customer, MembershipPlan } from '../../../types';
import { ActionMenu } from '../../ui/ActionMenu';
import { DrawerTabId } from './Customer360Drawer';
import { UnifiedCustomerRow } from './customerHubTypes';

export interface CustomerUnifiedTableProps {
  rows: UnifiedCustomerRow[];
  selectedKeys: Set<string>;
  onSelectAll: (checked: boolean) => void;
  onSelectOne: (key: string, checked: boolean) => void;
  sortField: 'name' | 'totalSpent' | 'bookingsCount' | 'joinedDate' | 'lastActive' | 'loyaltyPoints';
  sortOrder: 'asc' | 'desc';
  onSort: (field: 'name' | 'totalSpent' | 'bookingsCount' | 'joinedDate' | 'lastActive' | 'loyaltyPoints') => void;
  copiedId: string | null;
  onCopy: (text: string, label: string, id: string, e: React.MouseEvent) => void;
  onOpenRow: (row: UnifiedCustomerRow, tab?: DrawerTabId) => void;
  onOpenWhatsApp: (phone: string, name: string, e: React.MouseEvent) => void;
  onCall: (phone: string, e: React.MouseEvent) => void;
  onEmail: (email: string, name: string, e: React.MouseEvent) => void;
  onQuickLead: (row: UnifiedCustomerRow, e: React.MouseEvent) => void;
  onQuickInvoice: (row: UnifiedCustomerRow, e: React.MouseEvent) => void;
  onEditCrm: (crm: Customer) => void;
  onDeleteCrm: (crm: Customer) => void;
  onResetFilters: () => void;
  hasFilters: boolean;
  canDeleteCustomer: boolean;
  loadingPortal?: boolean;
  getActiveMembershipForCustomer: (customerId: string, customerEmail?: string) => any;
  membershipPlans: MembershipPlan[];
}

export const CustomerUnifiedTable: React.FC<CustomerUnifiedTableProps> = ({
  rows,
  selectedKeys,
  onSelectAll,
  onSelectOne,
  sortField,
  sortOrder,
  onSort,
  copiedId,
  onCopy,
  onOpenRow,
  onOpenWhatsApp,
  onCall,
  onEmail,
  onQuickLead,
  onQuickInvoice,
  onEditCrm,
  onDeleteCrm,
  onResetFilters,
  hasFilters,
  canDeleteCustomer,
  loadingPortal = false,
  getActiveMembershipForCustomer,
  membershipPlans,
}) => {
  const captionId = useId();

  const renderSortIcon = (field: typeof sortField) => {
    if (sortField !== field) return null;
    return (
      <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">
        {sortOrder === 'asc' ? 'arrow_upward' : 'arrow_downward'}
      </span>
    );
  };

  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className="customer-table-wrapper flex-1 custom-scrollbar"
    >
      <table className="customer-responsive-table w-full text-left">
        <caption id={captionId} className="visually-hidden">
          Unified directory of CRM customers and website portal accounts
        </caption>
        <thead>
          <tr className="bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-extrabold border-b border-slate-100 dark:border-slate-800">
            <th className="p-4 w-11 text-center">
              <input
                type="checkbox"
                aria-label="Select all visible customers"
                checked={rows.length > 0 && rows.every((r) => selectedKeys.has(r.rowKey))}
                onChange={(e) => onSelectAll(e.target.checked)}
                className="rounded text-primary focus:ring-primary cursor-pointer size-4"
              />
            </th>
            <th
              onClick={() => onSort('name')}
              className="p-4 cursor-pointer hover:text-primary transition-colors select-none"
            >
              <div className="flex items-center gap-1">
                Customer &amp; Account Type
                {renderSortIcon('name')}
              </div>
            </th>
            <th className="p-4">Contact &amp; Location</th>
            <th className="p-4">Online Portal Signals</th>
            <th
              onClick={() => onSort('bookingsCount')}
              className="p-4 cursor-pointer hover:text-primary transition-colors select-none"
            >
              <div className="flex items-center gap-1">
                Trips
                {renderSortIcon('bookingsCount')}
              </div>
            </th>
            <th
              onClick={() => onSort('totalSpent')}
              className="p-4 cursor-pointer hover:text-primary transition-colors select-none"
            >
              <div className="flex items-center gap-1">
                Spent &amp; Points
                {renderSortIcon('totalSpent')}
              </div>
            </th>
            <th
              onClick={() => onSort('lastActive')}
              className="p-4 cursor-pointer hover:text-primary transition-colors select-none"
            >
              <div className="flex items-center gap-1">
                Last Active
                {renderSortIcon('lastActive')}
              </div>
            </th>
            <th className="p-4 text-right">Actions</th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="p-12 text-center">
                {loadingPortal ? (
                  <div className="max-w-sm mx-auto space-y-2.5 py-2">
                    <div className="size-12 rounded-full bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center mx-auto text-indigo-500 animate-pulse">
                      <span className="material-symbols-outlined text-2xl">sync</span>
                    </div>
                    <h4 className="font-bold text-slate-800 dark:text-slate-200">Loading website &amp; CRM customers...</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Fetching registered website accounts, wishlists, and documents from the database.
                    </p>
                  </div>
                ) : (
                  <div className="max-w-sm mx-auto space-y-3">
                    <div className="size-14 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
                      <span className="material-symbols-outlined text-3xl">person_search</span>
                    </div>
                    <h4 className="font-bold text-slate-800 dark:text-slate-200">No customers match this view</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {hasFilters
                        ? 'Try clearing your search or resetting filters to view all CRM & website portal accounts.'
                        : 'Add a customer or wait for travelers to register on your website.'}
                    </p>
                    {hasFilters && (
                      <button
                        type="button"
                        onClick={onResetFilters}
                        className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-200 transition-colors"
                      >
                        Reset All Filters
                      </button>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const isSelected = selectedKeys.has(row.rowKey);
              const crm = row.crm;
              const portal = row.portal;
              const isVIP = crm?.type === 'VIP' || row.totalSpent >= 500000;
              const activeMem =
                getActiveMembershipForCustomer(crm?.id || (portal ? String(portal.id) : ''), row.email) ||
                portal?.activeMembership;
              const planDef = activeMem ? membershipPlans.find((p) => p.id === activeMem.planId) : null;

              return (
                <tr
                  key={row.rowKey}
                  onClick={() => onOpenRow(row, 'overview')}
                  className={`group hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                    isSelected ? 'bg-primary/5 dark:bg-primary/10' : ''
                  }`}
                >
                  <td data-cell="select" className="p-4 w-11 text-center" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}`}
                      checked={isSelected}
                      onChange={(e) => onSelectOne(row.rowKey, e.target.checked)}
                      className={`rounded text-primary focus:ring-primary cursor-pointer size-4 transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-40 group-hover:opacity-100'
                      }`}
                    />
                  </td>

                  <th scope="row" className="p-4 font-normal">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`size-10 rounded-xl flex items-center justify-center font-black text-sm text-white shadow-sm shrink-0 relative ${
                          activeMem ? 'ring-2 ring-amber-400' : ''
                        } ${
                          isVIP
                            ? 'bg-gradient-to-br from-amber-400 to-orange-600'
                            : row.sourceKind === 'portal_only'
                              ? 'bg-gradient-to-br from-indigo-500 to-violet-600'
                              : row.bookingsCount > 1
                                ? 'bg-gradient-to-br from-blue-500 to-indigo-600'
                                : 'bg-gradient-to-br from-slate-500 to-slate-700'
                        }`}
                      >
                        {(row.name || '?').charAt(0).toUpperCase()}
                        {activeMem && (
                          <span className="absolute -top-1 -right-1 size-4 bg-amber-400 rounded-full flex items-center justify-center text-[9px] text-white">
                            ★
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white text-sm group-hover:text-primary transition-colors customer-single-line max-w-[220px]">
                          {row.prefix ? `${row.prefix} ` : ''}
                          {row.name}
                        </p>
                        <div className="flex gap-1 mt-1 flex-wrap items-center">
                          {row.sourceKind === 'merged' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/40">
                              CRM + Portal
                            </span>
                          )}
                          {row.sourceKind === 'portal_only' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/40">
                              Website Login
                            </span>
                          )}
                          {row.sourceKind === 'crm_only' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              CRM Only
                            </span>
                          )}
                          {portal && !portal.isActive && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                              Login Suspended
                            </span>
                          )}
                          {activeMem && (
                            <span
                              className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded border"
                              style={{
                                backgroundColor: `${planDef?.color || '#CD7F32'}15`,
                                borderColor: `${planDef?.color || '#CD7F32'}40`,
                                color: planDef?.color || '#CD7F32',
                              }}
                            >
                              {activeMem.tier}
                            </span>
                          )}
                          {crm?.gstin && (
                            <span className="text-[10px] font-bold text-purple-600 bg-purple-50 dark:bg-purple-900/20 px-1.5 py-0.5 rounded">
                              GST
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </th>

                  <td data-label="Contact" className="p-4 text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-white customer-single-line max-w-[190px]">
                          {row.email || '—'}
                        </span>
                        {row.email && (
                          <button
                            type="button"
                            onClick={(e) => onCopy(row.email, 'Email', `email-${row.rowKey}`, e)}
                            className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-primary p-0.5 shrink-0"
                            aria-label="Copy email"
                          >
                            <span className="material-symbols-outlined text-[13px]">
                              {copiedId === `email-${row.rowKey}` ? 'done' : 'content_copy'}
                            </span>
                          </button>
                        )}
                      </div>
                      <span className="text-slate-500 dark:text-slate-400">{row.phone || '—'}</span>
                      {row.location && (
                        <span className="text-[11px] text-slate-400 flex items-center gap-0.5">
                          <span className="material-symbols-outlined text-[12px]">location_on</span>
                          {row.location}
                        </span>
                      )}
                    </div>
                  </td>

                  <td data-label="Portal Signals" className="p-4 text-xs" onClick={(e) => e.stopPropagation()}>
                    {portal ? (
                      <div className="flex flex-wrap gap-1.5">
                        {portal.wishlistCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenRow(row, 'wishlist')}
                            className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-bold text-[11px] hover:bg-rose-100"
                            title="View wishlisted packages"
                          >
                            ❤️ {portal.wishlistCount}
                          </button>
                        )}
                        {portal.pendingVisaDocsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenRow(row, 'documents')}
                            className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-bold text-[11px] hover:bg-amber-200"
                            title="Visa documents pending review"
                          >
                            🛂 {portal.pendingVisaDocsCount} Review
                          </button>
                        )}
                        {portal.documentsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenRow(row, 'documents')}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]"
                          >
                            📄 {portal.documentsCount}
                          </button>
                        )}
                        {portal.coTravelersCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenRow(row, 'documents')}
                            className="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 font-bold text-[11px]"
                          >
                            👨‍👩‍👧 {portal.coTravelersCount}
                          </button>
                        )}
                        {portal.unreadChatCount > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-indigo-600 text-white font-bold text-[11px]">
                            💬 {portal.unreadChatCount}
                          </span>
                        )}
                        {portal.wishlistCount === 0 &&
                          portal.pendingVisaDocsCount === 0 &&
                          portal.documentsCount === 0 &&
                          portal.coTravelersCount === 0 && (
                            <span className="text-[11px] text-slate-400">Logged-in member</span>
                          )}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">No portal account</span>
                    )}
                  </td>

                  <td data-label="Trips" className="p-4 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      <span className="material-symbols-outlined text-[14px] text-primary">flight_takeoff</span>
                      {row.bookingsCount} {row.bookingsCount === 1 ? 'trip' : 'trips'}
                    </span>
                  </td>

                  <td data-label="Spent & Points" className="p-4">
                    <p className="text-sm font-black text-slate-900 dark:text-white">
                      ₹{row.totalSpent.toLocaleString('en-IN')}
                    </p>
                    {portal && (
                      <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        🪙 {portal.loyaltyPoints.toLocaleString('en-IN')} pts
                      </p>
                    )}
                  </td>

                  <td data-label="Last Active" className="p-4 text-xs text-slate-500">
                    {row.lastActive ? new Date(row.lastActive).toLocaleDateString('en-IN') : '—'}
                  </td>

                  <td data-label="Actions" className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {row.phone && (
                        <button
                          type="button"
                          onClick={(e) => onOpenWhatsApp(row.whatsapp || row.phone, row.name, e)}
                          className="size-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 hover:bg-emerald-600 hover:text-white transition-all flex items-center justify-center"
                          title="WhatsApp"
                          aria-label="Chat on WhatsApp"
                        >
                          <span className="material-symbols-outlined text-[16px]">chat</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => onQuickLead(row, e)}
                        className="size-8 rounded-lg bg-primary/10 text-primary hover:bg-primary hover:text-white transition-all flex items-center justify-center"
                        title="Create Lead"
                        aria-label="Create new lead"
                      >
                        <span className="material-symbols-outlined text-[16px]">add_circle</span>
                      </button>

                      <ActionMenu
                        items={[
                          { label: 'Open 360° Hub', icon: 'visibility', onClick: () => onOpenRow(row, 'overview') },
                          ...(portal
                            ? [
                                { label: 'Wishlist & Enquiries', icon: 'favorite', onClick: () => onOpenRow(row, 'wishlist') },
                                { label: 'Vault, Visa & Co-Travelers', icon: 'folder_shared', onClick: () => onOpenRow(row, 'documents') },
                                { label: 'Loyalty & Bell Alerts', icon: 'toll', onClick: () => onOpenRow(row, 'loyalty') },
                              ]
                            : []),
                          ...(row.phone
                            ? [{ label: 'Call Customer', icon: 'call', onClick: () => onCall(row.phone, { stopPropagation: () => {} } as any) }]
                            : []),
                          ...(row.email
                            ? [{ label: 'Send Email', icon: 'mail', onClick: () => onEmail(row.email, row.name, { stopPropagation: () => {} } as any) }]
                            : []),
                          { label: 'Create GST Invoice', icon: 'receipt', onClick: () => onQuickInvoice(row, { stopPropagation: () => {} } as any) },
                          ...(crm
                            ? [
                                { label: 'Edit CRM Profile', icon: 'edit', onClick: () => onEditCrm(crm) },
                                ...(canDeleteCustomer
                                  ? [{ label: 'Delete CRM Record', icon: 'delete', onClick: () => onDeleteCrm(crm), danger: true }]
                                  : []),
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
};
