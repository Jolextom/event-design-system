"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, User, Users, CircleDollarSign, Hash, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Pass, PassType } from "../types";
import { createClient } from "@supabase/supabase-js";

interface EditPassModalProps {
    isOpen: boolean;
    onClose: () => void;
    pass: Pass;
    onPassUpdated: () => void;
}

export function EditPassModal({ isOpen, onClose, pass, onPassUpdated }: EditPassModalProps) {
    const [type, setType] = useState<PassType>(pass.type);
    const [title, setTitle] = useState(pass.title);
    const [description, setDescription] = useState(pass.description || "");
    const [isFree, setIsFree] = useState(pass.is_free);
    const [isHidden, setIsHidden] = useState(!!pass.is_hidden);
    const [price, setPrice] = useState(pass.price?.toString() || "0");
    const [quantity, setQuantity] = useState(pass.quantity_available.toString());
    const [groupSize, setGroupSize] = useState(pass.group_size?.toString() || "2");
    const [showForOptionId, setShowForOptionId] = useState(pass.show_for_option_id || "");
    const [questions, setQuestions] = useState<any[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    // Reset form when pass changes
    useEffect(() => {
        setType(pass.type);
        setTitle(pass.title);
        setDescription(pass.description || "");
        setIsFree(pass.is_free);
        setIsHidden(!!pass.is_hidden);
        setPrice(pass.price?.toString() || "0");
        setQuantity(pass.quantity_available.toString());
        setGroupSize(pass.group_size?.toString() || "2");
        setShowForOptionId(pass.show_for_option_id || "");
        setError(null);
    }, [pass]);

    useEffect(() => {
        if (!isOpen) return;

        const fetchQuestions = async () => {
            try {
                const supabase = createClient(
                    process.env.NEXT_PUBLIC_SUPABASE_URL!,
                    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
                );
                const { data } = await supabase
                    .from("questions")
                    .select("*, options:question_options!question_options_question_id_fkey(*)")
                    .eq("event_id", pass.event_id)
                    .eq("question_type", "select")
                    .order("question_order", { ascending: true });
                setQuestions(data || []);
            } catch (err) {
                console.error("Failed to fetch questions:", err);
            }
        };

        fetchQuestions();
    }, [isOpen, pass.event_id]);

    const handleClose = () => {
        setError(null);
        onClose();
    };

    const handleSubmit = async () => {
        if (!title.trim()) {
            setError("Title is required");
            return;
        }
        if (!quantity || parseInt(quantity) <= 0) {
            setError("Quantity must be greater than 0");
            return;
        }

        setIsSubmitting(true);
        setError(null);

        try {
            const supabase = createClient(
                process.env.NEXT_PUBLIC_SUPABASE_URL!,
                process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
            );

            const updatePayload = {
                title: title.trim(),
                description: description.trim() || null,
                price: isFree ? 0 : parseFloat(price) || 0,
                is_free: isFree,
                ...(isHidden !== !!pass.is_hidden && { is_hidden: isHidden }),
                type,
                quantity_available: parseInt(quantity),
                max_per_person: type === "individual" ? 1 : null,
                group_size: type === "group" ? parseInt(groupSize) || 2 : null,
                show_for_option_id: showForOptionId || null,
                updated_at: new Date().toISOString(),
            };

            const { error: updateError } = await supabase
                .from("passes")
                .update(updatePayload)
                .eq("id", pass.id);

            if (updateError) {
                setError(updateError.message);
                return;
            }

            handleClose();
            onPassUpdated();
        } catch (err: any) {
            setError(err?.message || "Failed to update pass");
        } finally {
            setIsSubmitting(false);
        }
    };

    if (!mounted) return null;

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <>
                    <motion.div
                        key="edit-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={handleClose}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
                    />
                    <motion.div
                        key="edit-modal"
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        transition={{ type: "spring", damping: 25, stiffness: 300 }}
                        className="fixed inset-0 flex items-center justify-center z-50 pointer-events-none p-4"
                    >
                        <div className="bg-white rounded-[32px] shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto pointer-events-auto">
                            {/* Header */}
                            <div className="flex items-center justify-between p-8 pb-6 border-b border-gray-100">
                                <div>
                                    <h2 className="text-xl font-black text-gray-900 tracking-tight">Edit Ticket</h2>
                                    <p className="text-xs text-gray-400 font-bold mt-1">Update ticket details</p>
                                </div>
                                <button
                                    onClick={handleClose}
                                    className="p-2.5 rounded-xl bg-gray-50 text-gray-400 hover:bg-gray-100 hover:text-gray-900 transition-all"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            {/* Body */}
                            <div className="p-8 space-y-8">
                                {/* Type Selector */}
                                <div className="space-y-3">
                                    <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                        Ticket Type
                                    </label>
                                    <div className="flex gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setType("individual")}
                                            className={cn(
                                                "flex-1 p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2",
                                                type === "individual"
                                                    ? "border-[var(--brand-blue)] bg-blue-50/50"
                                                    : "border-gray-100 bg-gray-50/50 hover:border-gray-200"
                                            )}
                                        >
                                            <div className={cn(
                                                "w-10 h-10 rounded-xl flex items-center justify-center",
                                                type === "individual" ? "bg-[var(--brand-blue)] text-white" : "bg-gray-100 text-gray-400"
                                            )}>
                                                <User className="w-5 h-5" />
                                            </div>
                                            <span className={cn(
                                                "text-xs font-black uppercase tracking-wider",
                                                type === "individual" ? "text-[var(--brand-blue)]" : "text-gray-500"
                                            )}>Individual</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setType("group")}
                                            className={cn(
                                                "flex-1 p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2",
                                                type === "group"
                                                    ? "border-[var(--brand-blue)] bg-blue-50/50"
                                                    : "border-gray-100 bg-gray-50/50 hover:border-gray-200"
                                            )}
                                        >
                                            <div className={cn(
                                                "w-10 h-10 rounded-xl flex items-center justify-center",
                                                type === "group" ? "bg-[var(--brand-blue)] text-white" : "bg-gray-100 text-gray-400"
                                            )}>
                                                <Users className="w-5 h-5" />
                                            </div>
                                            <span className={cn(
                                                "text-xs font-black uppercase tracking-wider",
                                                type === "group" ? "text-[var(--brand-blue)]" : "text-gray-500"
                                            )}>Group</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Title */}
                                <div className="space-y-3">
                                    <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                        Title <span className="text-red-400">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all"
                                    />
                                </div>

                                {/* Description */}
                                <div className="space-y-3">
                                    <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                        Description
                                    </label>
                                    <textarea
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        rows={2}
                                        className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all resize-none"
                                    />
                                </div>

                                {/* Pricing */}
                                <div className="space-y-3">
                                    <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                        Pricing
                                    </label>
                                    <div className="flex gap-4 items-center">
                                        <button
                                            type="button"
                                            onClick={() => setIsFree(!isFree)}
                                            className={cn(
                                                "flex items-center gap-2 px-4 py-3 rounded-xl border transition-all text-xs font-black uppercase tracking-wider",
                                                isFree
                                                    ? "bg-green-50 border-green-200 text-green-600"
                                                    : "bg-gray-50 border-gray-100 text-gray-400"
                                            )}
                                        >
                                            <div className={cn(
                                                "w-4 h-4 rounded-md border-2 flex items-center justify-center",
                                                isFree ? "bg-green-500 border-green-500" : "border-gray-300"
                                            )}>
                                                {isFree && <span className="text-white text-[10px]">✓</span>}
                                            </div>
                                            Free
                                        </button>
                                        {!isFree && (
                                            <div className="flex-1 relative">
                                                <CircleDollarSign className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                                                <input
                                                    type="number"
                                                    value={price}
                                                    onChange={(e) => setPrice(e.target.value)}
                                                    min="0"
                                                    step="0.01"
                                                    className="w-full pl-10 pr-5 py-3.5 bg-gray-50 border border-gray-100 rounded-xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Private: hidden from the public page, reachable only through its own link */}
                                <div className="space-y-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsHidden(!isHidden)}
                                        className={cn(
                                            "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-all",
                                            isHidden ? "bg-purple-50 border-purple-200" : "bg-gray-50 border-gray-100"
                                        )}
                                    >
                                        <div className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-md border-2", isHidden ? "bg-purple-500 border-purple-500" : "border-gray-300")}>
                                            {isHidden && <span className="text-white text-[10px]">✓</span>}
                                        </div>
                                        <span>
                                            <span className="block text-xs font-black uppercase tracking-wider text-gray-700">Private ticket</span>
                                            <span className="block text-xs font-bold text-gray-400">Not shown on the public page. Only people you send its link to can register for it (for example free tickets you hand out).</span>
                                        </span>
                                    </button>
                                </div>

                                {/* Quantity & Type-specific */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-3">
                                        <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                            Total Capacity
                                        </label>
                                        <div className="relative">
                                            <Hash className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                                            <input
                                                type="number"
                                                value={quantity}
                                                onChange={(e) => setQuantity(e.target.value)}
                                                min="1"
                                                className="w-full pl-10 pr-5 py-3.5 bg-gray-50 border border-gray-100 rounded-xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all"
                                            />
                                        </div>
                                    </div>

                                    {type === "group" && (
                                        <div className="space-y-3">
                                            <label className="text-[9px] font-black uppercase tracking-[0.25em] text-gray-400 block ml-1">
                                                Group Size
                                            </label>
                                            <div className="relative">
                                                <Users className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                                                <input
                                                    type="number"
                                                    value={groupSize}
                                                    onChange={(e) => setGroupSize(e.target.value)}
                                                    min="2"
                                                    max="50"
                                                    className="w-full pl-10 pr-5 py-3.5 bg-gray-50 border border-gray-100 rounded-xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Visibility Logic */}
                                <div className="space-y-4 pt-4 border-t border-gray-100">
                                    <div className="flex items-center gap-2">
                                        <Info className="w-4 h-4 text-[var(--brand-blue)]" />
                                        <label className="text-[10px] font-black uppercase tracking-[0.25em] text-gray-900 border-b border-[var(--brand-blue)]/30">
                                            Selection Logic
                                        </label>
                                    </div>
                                    <p className="text-[10px] text-gray-400 font-bold leading-relaxed">
                                        Optional: only show this ticket if the guest selects a specific option during registration.
                                    </p>
                                    
                                    <div className="space-y-3">
                                        <select
                                            value={showForOptionId}
                                            onChange={(e) => setShowForOptionId(e.target.value)}
                                            className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20 focus:border-[var(--brand-blue)] transition-all appearance-none cursor-pointer"
                                        >
                                            <option value="">Visible to Everyone</option>
                                            {questions.map(q => (
                                                <optgroup key={q.id} label={q.title}>
                                                    {q.options?.map((opt: any) => (
                                                        <option key={opt.id} value={opt.id}>
                                                            Show for: {opt.option_text}
                                                        </option>
                                                    ))}
                                                </optgroup>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {error && (
                                    <div className="p-4 bg-red-50 border border-red-100 rounded-xl text-sm text-red-600 font-bold">
                                        {error}
                                    </div>
                                )}
                            </div>

                            {/* Footer */}
                            <div className="p-8 pt-4 border-t border-gray-100 flex justify-end gap-3">
                                <button
                                    onClick={handleClose}
                                    className="px-6 py-3 text-sm font-black text-gray-500 hover:text-gray-900 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSubmit}
                                    disabled={isSubmitting}
                                    className={cn(
                                        "px-8 py-3 bg-gray-900 text-white rounded-2xl text-sm font-black shadow-xl shadow-gray-200 transition-all",
                                        isSubmitting
                                            ? "opacity-50 cursor-not-allowed"
                                            : "hover:bg-black hover:scale-[1.02] active:scale-95"
                                    )}
                                >
                                    {isSubmitting ? "Saving..." : "Save Changes"}
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>,
        document.body
    );
}
