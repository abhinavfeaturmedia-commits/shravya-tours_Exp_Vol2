import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CUSTOMER_JWT_KEY } from '../../../context/CustomerAuthContext';
import { BrandSelect } from '../../ui/BrandSelect';
import { confirmAction } from '../../ui/ConfirmDialog';
import { PortalDialog } from '../PortalDialog';
import {
  API_BASE,
  CoTraveler,
  DocVaultItem,
  fetchAuthenticatedFileBlobUrl,
} from '../customerPortalTypes';

export interface VaultTabProps {
  documents: DocVaultItem[];
  coTravelers: CoTraveler[];
  onRefreshDocuments: () => Promise<void> | void;
  onNavigateToTravelers?: () => void;
}

const DOC_CATEGORIES = [
  'All',
  'Passport',
  'Visa',
  'Flight Ticket',
  'Hotel Voucher',
  'Insurance',
  'Invoice',
] as const;

const DOC_UPLOAD_OPTIONS = DOC_CATEGORIES.filter(c => c !== 'All').map(c => ({
  value: c,
  label: c,
}));

const getExpiringPassports = (travelers: CoTraveler[]) => {
  const now = new Date();
  const sixMonthsLater = new Date();
  sixMonthsLater.setDate(sixMonthsLater.getDate() + 180);

  return travelers.filter(t => {
    if (!t.passport_expiry) return false;
    const exp = new Date(t.passport_expiry);
    if (isNaN(exp.getTime())) return false;
    return exp <= sixMonthsLater;
  });
};

export const VaultTab: React.FC<VaultTabProps> = ({
  documents,
  coTravelers,
  onRefreshDocuments,
  onNavigateToTravelers,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [docType, setDocType] = useState<string>('Passport');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Authenticated blob preview state
  const [previewDoc, setPreviewDoc] = useState<{
    doc: DocVaultItem;
    url: string;
    mimeType: string;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) {
        URL.revokeObjectURL(previewDoc.url);
      }
    };
  }, [previewDoc]);

  const closePreview = () => {
    if (previewDoc?.url) {
      URL.revokeObjectURL(previewDoc.url);
    }
    setPreviewDoc(null);
  };

  const expiringPassports = getExpiringPassports(coTravelers);

  const filteredDocs =
    selectedCategory === 'All'
      ? documents
      : documents.filter(d => (d.doc_type || '').toLowerCase() === selectedCategory.toLowerCase());

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      toast.error('Please pick a PDF or image file first.');
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      toast.error('File size must be under 10 MB.');
      return;
    }

    setUploading(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('docType', docType);

      const res = await fetch(`${API_BASE}/api/customer/documents`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to upload document');

      toast.success(`${docType} uploaded to your private Travel Vault.`);
      setSelectedFile(null);
      setShowUploadModal(false);
      await onRefreshDocuments();
    } catch (err: any) {
      toast.error(err.message || 'Document upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (doc: DocVaultItem) => {
    setLoadingPreviewId(doc.id);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY) || '';
      const { url, mimeType } = await fetchAuthenticatedFileBlobUrl(
        `/api/customer/documents/${doc.id}/file`,
        token
      );
      setPreviewDoc({ doc, url, mimeType });
    } catch (err: any) {
      toast.error(err.message || 'Unable to preview document');
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownload = async (doc: DocVaultItem) => {
    setDownloadingId(doc.id);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY) || '';
      const { url } = await fetchAuthenticatedFileBlobUrl(
        `/api/customer/documents/${doc.id}/file`,
        token
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.filename || `${doc.doc_type}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      toast.error(err.message || 'Unable to download document');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (doc: DocVaultItem) => {
    const ok = await confirmAction(
      `Remove "${doc.filename || doc.doc_type}" from your private Travel Vault? This cannot be undone.`
    );
    if (!ok) return;

    setDeletingId(doc.id);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/documents/${doc.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not delete document');
      }
      toast.success('Document removed from your vault.');
      await onRefreshDocuments();
    } catch (err: any) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setDeletingId(null);
    }
  };

  const getCategoryIcon = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes('passport')) return 'badge';
    if (t.includes('visa')) return 'verified';
    if (t.includes('flight')) return 'flight';
    if (t.includes('hotel')) return 'hotel';
    if (t.includes('insurance')) return 'shield';
    if (t.includes('invoice')) return 'receipt_long';
    return 'description';
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FDF3E7] text-[#C9732A] border border-[#F2DFC6] flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">folder_shared</span>
          </div>
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-slate-900">
              Private Travel Vault
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Private account-gated storage accessible only when signed in with your account credentials. Supports PDF &amp; image copies up to 10 MB.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowUploadModal(true)}
          className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
          Upload Document
        </button>
      </div>

      {/* Co-Traveler Passport Expiry Alert */}
      {expiringPassports.length > 0 && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-rose-600 mt-0.5" aria-hidden="true">warning</span>
            <div>
              <p className="text-xs sm:text-sm font-bold text-rose-900">
                Passport Validity Alert ({expiringPassports.length} Co-Traveler
                {expiringPassports.length > 1 ? 's' : ''})
              </p>
              <p className="text-xs text-rose-700 mt-0.5">
                {expiringPassports
                  .map(t => `${t.name} (expires ${new Date(t.passport_expiry!).toLocaleDateString('en-IN')})`)
                  .join(', ')}{' '}
                — most international destinations require at least 6 months validity beyond return.
              </p>
            </div>
          </div>
          {onNavigateToTravelers && (
            <button
              type="button"
              onClick={onNavigateToTravelers}
              className="shrink-0 text-xs font-bold text-rose-800 bg-white border border-rose-200 px-3.5 py-2 rounded-xl hover:bg-rose-100/60"
            >
              Update Co-Travelers
            </button>
          )}
        </div>
      )}

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {DOC_CATEGORIES.map(cat => {
          const active = selectedCategory === cat;
          const count =
            cat === 'All'
              ? documents.length
              : documents.filter(d => (d.doc_type || '').toLowerCase() === cat.toLowerCase()).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-full text-xs font-bold border transition-all inline-flex items-center gap-1.5 ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-[#EDE8DF] hover:border-slate-300'
              }`}
            >
              <span>{cat}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  active ? 'bg-white/20 text-white' : 'bg-[#F5EFE6] text-slate-700'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Document Grid / Empty State */}
      {filteredDocs.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocs.map(doc => (
            <div
              key={doc.id}
              className="bg-white rounded-3xl border border-[#EDE8DF] p-5 shadow-sm flex flex-col justify-between gap-4 hover:shadow-md transition-shadow"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#FDF3E7] text-[#C9732A] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    {getCategoryIcon(doc.doc_type)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#F5EFE6] text-slate-700">
                    {doc.doc_type}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 truncate mt-1" title={doc.filename}>
                    {doc.filename || `${doc.doc_type} Document`}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Added{' '}
                    {doc.created_at
                      ? new Date(doc.created_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : 'Recently'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#F4EFE7]">
                <button
                  type="button"
                  disabled={loadingPreviewId === doc.id}
                  onClick={() => handlePreview(doc)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] border border-[#EDE8DF] text-slate-800 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">visibility</span>
                  {loadingPreviewId === doc.id ? 'Loading...' : 'Preview'}
                </button>
                <button
                  type="button"
                  disabled={downloadingId === doc.id}
                  onClick={() => handleDownload(doc)}
                  aria-label={`Download ${doc.filename || doc.doc_type}`}
                  className="p-2 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] border border-[#EDE8DF] text-slate-700 transition-colors disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
                </button>
                <button
                  type="button"
                  disabled={deletingId === doc.id}
                  onClick={() => handleDelete(doc)}
                  aria-label={`Delete ${doc.filename || doc.doc_type}`}
                  className="p-2 rounded-xl bg-white hover:bg-rose-50 border border-[#EDE8DF] hover:border-rose-200 text-slate-400 hover:text-rose-600 transition-colors disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F6F2EA] text-slate-400 flex items-center justify-center mb-3">
            <span className="material-symbols-outlined text-3xl" aria-hidden="true">folder_open</span>
          </div>
          <h3 className="font-display font-bold text-base text-slate-900">
            No Documents in This Category
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Upload PDF or image copies of your passports, visas, tickets, and vouchers for quick transit access.
          </p>
          <button
            type="button"
            onClick={() => {
              if (selectedCategory !== 'All') setDocType(selectedCategory);
              setShowUploadModal(true);
            }}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
            Upload {selectedCategory === 'All' ? 'First File' : selectedCategory}
          </button>
        </div>
      )}

      {/* Passport & Visa Rule Reminder */}
      <div className="bg-amber-50/70 border border-amber-200 rounded-2xl px-5 py-4 flex items-start gap-3">
        <span className="material-symbols-outlined text-[#C9732A] mt-0.5" aria-hidden="true">verified_user</span>
        <div>
          <p className="text-xs font-bold text-slate-900">Passport &amp; Visa Rule Reminder</p>
          <p className="text-xs text-slate-600 mt-0.5">
            Ensure all passports have at least 6 months validity from your scheduled return date, and keep digital copies of confirmed hotel vouchers ready at immigration counters.
          </p>
        </div>
      </div>

      {/* Upload Document Dialog */}
      <PortalDialog
        open={showUploadModal}
        onClose={() => !uploading && setShowUploadModal(false)}
        title="Upload to Travel Vault"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleUploadSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Document Category
            </label>
            <BrandSelect
              value={docType}
              onChange={e => setDocType(e.target.value)}
              options={DOC_UPLOAD_OPTIONS}
              placeholder="Select category"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
            />
          </div>

          <div>
            <label
              htmlFor="vault-file-input"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Choose File (PDF, JPG, PNG, WebP — max 10 MB)
            </label>
            <label
              htmlFor="vault-file-input"
              className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[#DDD5C7] bg-[#FDFBF7] hover:border-[#C9732A] cursor-pointer transition-colors text-center"
            >
              <span className="material-symbols-outlined text-3xl text-[#C9732A] mb-2" aria-hidden="true">
                cloud_upload
              </span>
              <span className="text-xs font-bold text-slate-800">
                {selectedFile ? selectedFile.name : 'Click to browse your device'}
              </span>
              <span className="text-[11px] text-slate-400 mt-1">
                {selectedFile
                  ? `${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                  : 'Accepted formats: .pdf, .jpg, .jpeg, .png, .webp'}
              </span>
              <input
                id="vault-file-input"
                type="file"
                accept=".pdf,application/pdf,image/*"
                className="visually-hidden-input"
                onChange={e => setSelectedFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => setShowUploadModal(false)}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#EDE8DF] text-slate-700 text-xs font-bold hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Save Securely'}
            </button>
          </div>
        </form>
      </PortalDialog>

      {/* Secure Preview Dialog */}
      <PortalDialog
        open={Boolean(previewDoc)}
        onClose={closePreview}
        title={previewDoc?.doc.filename || previewDoc?.doc.doc_type || 'Document Preview'}
        maxWidthClass="max-w-3xl"
        headerRight={
          previewDoc ? (
            <button
              type="button"
              onClick={() => handleDownload(previewDoc.doc)}
              className="px-3 py-1.5 rounded-xl bg-[#C9732A] text-white text-xs font-bold hover:bg-[#A85E1E]"
            >
              Download
            </button>
          ) : null
        }
      >
        <div className="p-4 bg-slate-100 flex-1 overflow-auto flex items-center justify-center min-h-[360px]">
          {previewDoc &&
            (previewDoc.mimeType.includes('pdf') ||
            previewDoc.doc.filename?.toLowerCase().endsWith('.pdf') ? (
              <iframe
                src={previewDoc.url}
                title={previewDoc.doc.filename || 'PDF Preview'}
                className="w-full h-[65vh] rounded-xl bg-white border border-slate-200"
              />
            ) : (
              <img
                src={previewDoc.url}
                alt={previewDoc.doc.filename || previewDoc.doc.doc_type}
                className="max-w-full max-h-[65vh] object-contain rounded-xl shadow-sm bg-white"
              />
            ))}
        </div>
      </PortalDialog>
    </div>
  );
};
