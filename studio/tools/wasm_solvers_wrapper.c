#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "crapto1.h"
#include "mfkey.h"
#include "parity.h"
#include "common.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define WASM_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define WASM_EXPORT
#endif

typedef struct {
    uint32_t ntp;
    uint32_t ks1;
} WasmNtpKs1;

typedef struct {
    uint64_t key;
    int count;
} WasmCountKey;

static int cmp_u64(const void *a, const void *b) {
    uint64_t va = *(const uint64_t *)a;
    uint64_t vb = *(const uint64_t *)b;
    if (va < vb) return -1;
    if (va > vb) return 1;
    return 0;
}

static int cmp_count_key(const void *a, const void *b) {
    int ca = ((const WasmCountKey *)a)->count;
    int cb = ((const WasmCountKey *)b)->count;
    return cb - ca;
}

static uint8_t valid_nonce_local(uint32_t Nt, uint32_t NtEnc, uint32_t Ks1, const uint8_t *parity) {
    return (
        (oddparity8((Nt >> 24) & 0xFF) == ((parity[0]) ^ oddparity8((NtEnc >> 24) & 0xFF) ^ BIT(Ks1, 16))) &&
        (oddparity8((Nt >> 16) & 0xFF) == ((parity[1]) ^ oddparity8((NtEnc >> 16) & 0xFF) ^ BIT(Ks1, 8))) &&
        (oddparity8((Nt >> 8) & 0xFF) == ((parity[2]) ^ oddparity8((NtEnc >> 8) & 0xFF) ^ BIT(Ks1, 0)))
    ) ? 1 : 0;
}

static int run_nested_core(const WasmNtpKs1 *pNK, uint32_t pnk_count, uint32_t authuid, uint8_t *out_keys, int max_keys) {
    if (!pNK || pnk_count == 0 || !out_keys || max_keys <= 0) return 0;

    uint32_t cap = 4096;
    uint32_t total = 0;
    uint64_t *all_keys = (uint64_t *)malloc(cap * sizeof(uint64_t));
    if (!all_keys) return 0;

    for (uint32_t i = 0; i < pnk_count; i++) {
        uint32_t nt_probe = pNK[i].ntp ^ authuid;
        uint32_t ks1 = pNK[i].ks1;
        struct Crypto1State *rev_start = lfsr_recovery32(ks1, nt_probe);
        if (!rev_start) continue;

        struct Crypto1State *rev = rev_start;
        while ((rev->odd != 0x0U) || (rev->even != 0x0U)) {
            uint64_t lfsr = 0;
            lfsr_rollback_word(rev, nt_probe, 0);
            crypto1_get_lfsr(rev, &lfsr);
            if (total >= cap) {
                uint32_t new_cap = cap * 2U;
                uint64_t *tmp = (uint64_t *)realloc(all_keys, new_cap * sizeof(uint64_t));
                if (!tmp) {
                    free(rev_start);
                    free(all_keys);
                    return 0;
                }
                all_keys = tmp;
                cap = new_cap;
            }
            all_keys[total++] = lfsr;
            rev++;
        }
        free(rev_start);
    }

    if (total == 0) {
        free(all_keys);
        return 0;
    }

    qsort(all_keys, total, sizeof(uint64_t), cmp_u64);

    WasmCountKey *counts = (WasmCountKey *)calloc(total, sizeof(WasmCountKey));
    if (!counts) {
        free(all_keys);
        return 0;
    }

    uint32_t unique_n = 0;
    int dup = 0;
    for (uint32_t i = 0; i < total; i++) {
        if (i + 1 < total && all_keys[i + 1] == all_keys[i]) {
            dup++;
        } else {
            counts[unique_n].key = all_keys[i];
            counts[unique_n].count = dup;
            unique_n++;
            dup = 0;
        }
    }
    free(all_keys);

    qsort(counts, unique_n, sizeof(WasmCountKey), cmp_count_key);

    int limit = max_keys < 50 ? max_keys : 50;
    if ((uint32_t)limit > unique_n) limit = (int)unique_n;

    int found = 0;
    for (int i = 0; i < limit; i++) {
        if (counts[i].count <= 0) break;
        num_to_bytes(counts[i].key, 6, out_keys + (found * 6));
        found++;
    }
    free(counts);
    return found;
}

WASM_EXPORT
int solve_mfkey32v2(
    uint32_t uid,
    uint32_t nt0,
    uint32_t nr0_enc,
    uint32_t ar0_enc,
    uint32_t nt1,
    uint32_t nr1_enc,
    uint32_t ar1_enc,
    uint8_t *out_key6
) {
    if (!out_key6) return 0;
    uint32_t p64 = prng_successor(nt0, 64);
    uint32_t p64b = prng_successor(nt1, 64);
    struct Crypto1State *s = lfsr_recovery32(ar0_enc ^ p64, 0);
    if (!s) return 0;

    int ok = 0;
    for (struct Crypto1State *t = s; (t->odd | t->even) != 0; ++t) {
        uint64_t key = 0;
        lfsr_rollback_word(t, 0, 0);
        lfsr_rollback_word(t, nr0_enc, 1);
        lfsr_rollback_word(t, uid ^ nt0, 0);
        crypto1_get_lfsr(t, &key);

        crypto1_word(t, uid ^ nt1, 0);
        crypto1_word(t, nr1_enc, 1);
        if (ar1_enc == (crypto1_word(t, 0, 0) ^ p64b)) {
            num_to_bytes(key, 6, out_key6);
            ok = 1;
            break;
        }
    }
    free(s);
    return ok;
}

WASM_EXPORT
int solve_nested(
    uint32_t uid,
    uint32_t dist,
    const uint32_t *triplets,
    int triplet_count,
    uint8_t *out_keys,
    int max_keys
) {
    if (!triplets || triplet_count <= 0 || !out_keys || max_keys <= 0) return 0;

    uint32_t cap = (uint32_t)triplet_count * 32U;
    WasmNtpKs1 *pnk = (WasmNtpKs1 *)malloc(cap * sizeof(WasmNtpKs1));
    if (!pnk) return 0;

    uint32_t j = 0;
    for (int i = 0; i < triplet_count; i++) {
        uint32_t nt1 = triplets[i * 3 + 0];
        uint32_t nt2 = triplets[i * 3 + 1];
        uint32_t par_int = triplets[i * 3 + 2];
        uint8_t par_arr[3] = {0, 0, 0};
        if (par_int != 0) {
            par_arr[0] = (uint8_t)((par_int >> 0) & 0x01U);
            par_arr[1] = (uint8_t)((par_int >> 1) & 0x01U);
            par_arr[2] = (uint8_t)((par_int >> 2) & 0x01U);
        }
        uint32_t start_d = dist > 14U ? (dist - 14U) : 0U;
        uint32_t end_d = dist + 14U;
        uint32_t nttest = prng_successor(nt1, start_d);
        for (uint32_t m = start_d; m <= end_d; m++) {
            uint32_t ks1 = nt2 ^ nttest;
            if (valid_nonce_local(nttest, nt2, ks1, par_arr)) {
                if (j >= cap) {
                    uint32_t new_cap = cap * 2U;
                    WasmNtpKs1 *tmp = (WasmNtpKs1 *)realloc(pnk, new_cap * sizeof(WasmNtpKs1));
                    if (!tmp) {
                        free(pnk);
                        return 0;
                    }
                    pnk = tmp;
                    cap = new_cap;
                }
                pnk[j].ntp = nttest;
                pnk[j].ks1 = ks1;
                j++;
            }
            nttest = prng_successor(nttest, 1);
        }
    }

    int res = run_nested_core(pnk, j, uid, out_keys, max_keys);
    free(pnk);
    return res;
}

WASM_EXPORT
int solve_staticnested(
    uint32_t uid,
    uint32_t key_type,
    const uint32_t *pairs,
    int pair_count,
    uint8_t *out_keys,
    int max_keys
) {
    if (!pairs || pair_count <= 0 || !out_keys || max_keys <= 0) return 0;

    WasmNtpKs1 *pnk = (WasmNtpKs1 *)malloc((size_t)pair_count * sizeof(WasmNtpKs1));
    if (!pnk) return 0;

    uint32_t dist = 160U;
    bool initialized = false;
    uint32_t j = 0;

    for (int i = 0; i < pair_count; i++) {
        uint32_t nt1 = pairs[i * 2 + 0];
        uint32_t nt2 = pairs[i * 2 + 1];
        if (!initialized) {
            if (nt1 == 0x01200145U) {
                dist = 160U;
            } else if (nt1 == 0x009080A2U) {
                if (key_type == 0x61U) {
                    dist = 161U;
                } else if (key_type == 0x60U) {
                    dist = 160U;
                } else {
                    free(pnk);
                    return 0;
                }
            } else {
                free(pnk);
                return 0;
            }
            initialized = true;
        }
        uint32_t nttest = prng_successor(nt1, dist);
        pnk[j].ntp = nttest;
        pnk[j].ks1 = nt2 ^ nttest;
        j++;
        dist += 160U;
    }

    int res = run_nested_core(pnk, j, uid, out_keys, max_keys);
    free(pnk);
    return res;
}

WASM_EXPORT
int solve_darkside(
    uint32_t uid,
    const uint32_t *nt_nr_ar,
    const uint64_t *ks_par,
    int count,
    uint8_t *out_keys,
    int max_keys
) {
    if (!nt_nr_ar || !ks_par || count <= 0 || !out_keys || max_keys <= 0) return 0;

    uint64_t *keylist = NULL;
    uint64_t *last_keylist = NULL;
    uint32_t keycount = 0;
    int found = 0;

    for (int i = 0; i < count; i++) {
        uint32_t nt = nt_nr_ar[i * 3 + 0];
        uint32_t nr = nt_nr_ar[i * 3 + 1];
        uint32_t ar = nt_nr_ar[i * 3 + 2];
        uint64_t ks_list = ks_par[i * 2 + 0];
        uint64_t par_list = ks_par[i * 2 + 1];

        keycount = nonce2key(uid, nt, nr, ar, par_list, ks_list, &keylist);
        if (keycount == 0) {
            continue;
        }

        if (par_list == 0) {
            qsort(keylist, keycount, sizeof(*keylist), compare_uint64);
            uint32_t inter_cnt = intersection(last_keylist, keylist);
            if (inter_cnt == 0) {
                free(last_keylist);
                last_keylist = keylist;
                keylist = NULL;
                continue;
            }
            free(keylist);
            keylist = NULL;
            int n = (int)inter_cnt < max_keys ? (int)inter_cnt : max_keys;
            for (int j = 0; j < n; j++) {
                num_to_bytes(last_keylist[j], 6, out_keys + (j * 6));
            }
            found = n;
            break;
        } else {
            int n = (int)keycount < max_keys ? (int)keycount : max_keys;
            for (int j = 0; j < n; j++) {
                num_to_bytes(keylist[j], 6, out_keys + (j * 6));
            }
            found = n;
            free(keylist);
            keylist = NULL;
            break;
        }
    }

    if (last_keylist == keylist && last_keylist != NULL) {
        free(keylist);
    } else {
        free(last_keylist);
        free(keylist);
    }
    return found;
}

/* --- FM11RF08S Backdoored Static Nested (IACR ePrint 2024/1275) --- */

static uint16_t rf08s_i_lfsr16[1 << 16];
static uint16_t rf08s_s_lfsr16[1 << 16];
static bool rf08s_lfsr16_ready = false;

static void ensure_rf08s_lfsr16_table(void) {
    if (rf08s_lfsr16_ready) return;
    uint16_t x = 1;
    for (uint16_t i = 1; i; ++i) {
        rf08s_i_lfsr16[(x & 0xff) << 8 | x >> 8] = i;
        rf08s_s_lfsr16[i] = (x & 0xff) << 8 | x >> 8;
        x = (uint16_t)(x >> 1 | (x ^ x >> 2 ^ x >> 3 ^ x >> 5) << 15);
    }
    rf08s_lfsr16_ready = true;
}

static uint16_t rf08s_prev_lfsr16(uint16_t nonce) {
    uint16_t i = rf08s_i_lfsr16[nonce];
    if (i <= 1) {
        i = 0xffff;
    } else {
        i--;
    }
    return rf08s_s_lfsr16[i];
}

static uint16_t rf08s_compute_seednt16_nt32(uint32_t nt32, uint64_t key) {
    static const uint8_t a[] = {0, 8, 9, 4, 6, 11, 1, 15, 12, 5, 2, 13, 10, 14, 3, 7};
    static const uint8_t b[] = {0, 13, 1, 14, 4, 10, 15, 7, 5, 3, 8, 6, 9, 2, 12, 11};
    uint16_t nt = (uint16_t)(nt32 >> 16);
    for (uint8_t i = 0; i < 14; i++) {
        nt = rf08s_prev_lfsr16(nt);
    }
    bool odd = true;
    for (uint8_t i = 0; i < 6 * 8; i += 8) {
        if (odd) {
            nt ^= (a[(key >> i) & 0xF]);
            nt ^= (b[(key >> i >> 4) & 0xF]) << 4;
        } else {
            nt ^= (b[(key >> i) & 0xF]);
            nt ^= (a[(key >> i >> 4) & 0xF]) << 4;
        }
        odd = !odd;
        for (uint8_t j = 0; j < 8; j++) {
            nt = rf08s_prev_lfsr16(nt);
        }
    }
    return nt;
}

static uint64_t *rf08s_generate_1nt_keys(uint32_t authuid, uint32_t nt, uint32_t nt_enc, uint32_t nt_par_err, uint32_t *out_count) {
    *out_count = 0;
    uint32_t cap = 1U << 18;
    uint64_t *keys = (uint64_t *)malloc((size_t)cap * sizeof(uint64_t));
    if (!keys) return NULL;

    uint32_t ks1 = nt ^ nt_enc;
    struct Crypto1State *rev_start = lfsr_recovery32(ks1, nt ^ authuid);
    if (!rev_start) {
        free(keys);
        return NULL;
    }
    struct Crypto1State *s = crypto1_create(0);
    if (!s) {
        crypto1_destroy(rev_start);
        free(keys);
        return NULL;
    }

    uint8_t nt_par_enc =
        ((((nt_par_err >> 3) & 1U) ^ oddparity8((nt_enc >> 24) & 0xFF)) << 3) |
        ((((nt_par_err >> 2) & 1U) ^ oddparity8((nt_enc >> 16) & 0xFF)) << 2) |
        ((((nt_par_err >> 1) & 1U) ^ oddparity8((nt_enc >> 8) & 0xFF)) << 1) |
        (((nt_par_err & 1U) ^ oddparity8(nt_enc & 0xFF)) << 0);
    uint8_t lastpar1 = oddparity8((uint8_t)(nt & 0xFF));

    uint32_t count = 0;
    struct Crypto1State *rev = rev_start;
    while ((rev->odd != 0x0U) || (rev->even != 0x0U)) {
        uint64_t lfsr = 0;
        lfsr_rollback_word(rev, nt ^ authuid, 0);
        crypto1_get_lfsr(rev, &lfsr);

        crypto1_init(s, lfsr);
        crypto1_word(s, nt ^ authuid, 0);
        uint32_t ks2 = crypto1_word(s, 0, 0);
        uint8_t kslastp = (uint8_t)((ks2 >> 24) & 1U);
        uint8_t lastpar2 = (uint8_t)((nt_par_enc & 1U) ^ kslastp);
        if (lastpar1 == lastpar2) {
            if (count >= cap) {
                uint32_t new_cap = cap * 2U;
                uint64_t *tmp = (uint64_t *)realloc(keys, (size_t)new_cap * sizeof(uint64_t));
                if (!tmp) break;
                keys = tmp;
                cap = new_cap;
            }
            keys[count++] = lfsr;
        }
        rev++;
    }

    crypto1_destroy(s);
    crypto1_destroy(rev_start);
    *out_count = count;
    return keys;
}

WASM_EXPORT
int solve_rf08s_filter(
    uint32_t uid,
    uint32_t nt_a,
    uint32_t nt_enc_a,
    uint32_t par_err_a,
    uint32_t nt_b,
    uint32_t nt_enc_b,
    uint32_t par_err_b,
    uint32_t side,
    uint8_t *out_keys,
    int max_keys
) {
    if (!out_keys || max_keys <= 0) return 0;
    ensure_rf08s_lfsr16_table();

    uint32_t count_a = 0, count_b = 0;
    uint64_t *keys_a = rf08s_generate_1nt_keys(uid, nt_a, nt_enc_a, par_err_a, &count_a);
    uint64_t *keys_b = rf08s_generate_1nt_keys(uid, nt_b, nt_enc_b, par_err_b, &count_b);
    if (!keys_a || !keys_b) {
        free(keys_a);
        free(keys_b);
        return 0;
    }

    int written = 0;
    bool emit_a = (side == 0);
    if (nt_a == nt_b) {
        uint64_t *src = emit_a ? keys_a : keys_b;
        uint32_t n = emit_a ? count_a : count_b;
        for (uint32_t i = 0; i < n && written < max_keys; i++) {
            num_to_bytes(src[i], 6, out_keys + (written * 6));
            written++;
        }
        free(keys_a);
        free(keys_b);
        return written;
    }

    uint8_t *seen = (uint8_t *)calloc(1 << 16, sizeof(uint8_t));
    if (!seen) {
        free(keys_a);
        free(keys_b);
        return 0;
    }

    if (emit_a) {
        for (uint32_t j = 0; j < count_b; j++) {
            seen[rf08s_compute_seednt16_nt32(nt_b, keys_b[j])] = 1;
        }
        for (uint32_t i = 0; i < count_a && written < max_keys; i++) {
            if (seen[rf08s_compute_seednt16_nt32(nt_a, keys_a[i])]) {
                num_to_bytes(keys_a[i], 6, out_keys + (written * 6));
                written++;
            }
        }
    } else {
        for (uint32_t i = 0; i < count_a; i++) {
            seen[rf08s_compute_seednt16_nt32(nt_a, keys_a[i])] = 1;
        }
        for (uint32_t j = 0; j < count_b && written < max_keys; j++) {
            if (seen[rf08s_compute_seednt16_nt32(nt_b, keys_b[j])]) {
                num_to_bytes(keys_b[j], 6, out_keys + (written * 6));
                written++;
            }
        }
    }

    free(seen);
    free(keys_a);
    free(keys_b);
    return written;
}

WASM_EXPORT
int solve_rf08s_1key(
    uint32_t uid,
    uint32_t nt_known,
    const uint8_t *key_known6,
    uint32_t nt_target,
    uint32_t nt_enc_target,
    uint32_t par_err_target,
    uint8_t *out_keys,
    int max_keys
) {
    if (!key_known6 || !out_keys || max_keys <= 0) return 0;
    ensure_rf08s_lfsr16_table();

    uint64_t key_known = 0;
    for (int i = 0; i < 6; i++) {
        key_known = (key_known << 8) | key_known6[i];
    }

    uint32_t count = 0;
    uint64_t *keys = rf08s_generate_1nt_keys(uid, nt_target, nt_enc_target, par_err_target, &count);
    if (!keys) return 0;

    int written = 0;
    if (nt_known == nt_target) {
        for (uint32_t i = 0; i < count && written < max_keys; i++) {
            num_to_bytes(keys[i], 6, out_keys + (written * 6));
            written++;
        }
        free(keys);
        return written;
    }

    uint16_t seed_known = rf08s_compute_seednt16_nt32(nt_known, key_known);
    for (uint32_t i = 0; i < count && written < max_keys; i++) {
        if (rf08s_compute_seednt16_nt32(nt_target, keys[i]) == seed_known) {
            num_to_bytes(keys[i], 6, out_keys + (written * 6));
            written++;
        }
    }

    free(keys);
    return written;
}
