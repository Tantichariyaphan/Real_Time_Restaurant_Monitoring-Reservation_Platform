import os
import json
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

# ตั้งค่าสไตล์กราฟ
plt.style.use('seaborn-v0_8-whitegrid' if 'seaborn-v0_8-whitegrid' in plt.style.available else 'default')
plt.rcParams['font.sans-serif'] = ['DejaVu Sans', 'Tahoma']
plt.rcParams['axes.unicode_minus'] = False

# 1. กำหนดไฟล์ JSON ทางเข้า (เปลี่ยนชื่อไฟล์ตามจริงได้ที่นี่)
FILES = {
    0.25: "person_detection_results_0.25.json",
    0.30: "person_detection_results_0.30.json",
    0.35: "person_detection_results_0.35.json"
}

OUTPUT_DIR = "confidence_comparison"
os.makedirs(OUTPUT_DIR, exist_ok=True)

# 2. อ่านข้อมูลและประมวลผล Metrics
summary_data = []

for conf, filepath in FILES.items():
    if not os.path.exists(filepath):
        print(f"Warning: File {filepath} not found. Skipping...")
        continue
        
    with open(filepath, 'r', encoding='utf-8') as f:
        data = json.load(f)
        
    summary = data.get("summary", {})
    total = summary.get("total_samples", 0)
    under = summary.get("under_counting_instances", 0)
    over = summary.get("over_counting_instances", 0)
    
    summary_data.append({
        "Confidence Threshold": conf,
        "Total Samples": total,
        "Exact Accuracy (%)": summary.get("exact_accuracy_percent", 0.0),
        "MAE (persons/img)": summary.get("mean_absolute_error_mae", 0.0),
        "Mean Relative Error (%)": summary.get("mean_relative_error_percent", 0.0),
        "Under-count Count": under,
        "Over-count Count": over,
        "Under-count Rate (%)": round((under / total) * 100, 2) if total > 0 else 0,
        "Over-count Rate (%)": round((over / total) * 100, 2) if total > 0 else 0
    })

df_summary = pd.DataFrame(summary_data)

# บันทึกตารางเปรียบเทียบเป็น CSV และ Excel
df_summary.to_csv(os.path.join(OUTPUT_DIR, "summary_metrics.csv"), index=False)
df_summary.to_excel(os.path.join(OUTPUT_DIR, "summary_metrics.xlsx"), index=False)

print("--- Summary Comparison Table ---")
print(df_summary.to_string(index=False))

# 3. พล็อต กราฟเปรียบเทียบ
if not df_summary.empty:
    fig, axes = plt.subplots(1, 3, figsize=(18, 5))
    x_labels = [str(c) for c in df_summary["Confidence Threshold"]]

    # Graph 1: Exact Accuracy vs MAE
    ax1 = axes[0]
    color = 'tab:blue'
    ax1.set_xlabel('Confidence Threshold')
    ax1.set_ylabel('Exact Accuracy (%)', color=color)
    l1 = ax1.plot(x_labels, df_summary['Exact Accuracy (%)'], color=color, marker='o', linewidth=2, label='Accuracy (%)')
    ax1.tick_params(axis='y', labelcolor=color)

    ax1_twin = ax1.twinx()
    color = 'tab:red'
    ax1_twin.set_ylabel('MAE (persons/image)', color=color)
    l2 = ax1_twin.plot(x_labels, df_summary['MAE (persons/img)'], color=color, marker='s', linestyle='--', linewidth=2, label='MAE')
    ax1_twin.tick_params(axis='y', labelcolor=color)
    ax1.set_title('Exact Accuracy vs MAE')

    # Graph 2: Under-counting vs Over-counting Count
    ax2 = axes[1]
    df_melted = df_summary.melt(id_vars=['Confidence Threshold'], 
                                value_vars=['Under-count Count', 'Over-count Count'],
                                var_name='Type', value_name='Count')
    sns.barplot(data=df_melted, x='Confidence Threshold', y='Count', hue='Type', ax=ax2, palette=['#ff7f0e', '#2ca02c'])
    ax2.set_title('Under-counting vs Over-counting Instances')
    ax2.set_ylabel('Number of Instances')

    # Graph 3: Error Proportion Breakdown (%)
    ax3 = axes[2]
    correct_cnt = df_summary['Total Samples'] - df_summary['Under-count Count'] - df_summary['Over-count Count']
    
    p1 = ax3.bar(x_labels, correct_cnt, label='Correct', color='#2ca02c')
    p2 = ax3.bar(x_labels, df_summary['Under-count Count'], bottom=correct_cnt, label='Under-count', color='#1f77b4')
    p3 = ax3.bar(x_labels, df_summary['Over-count Count'], bottom=correct_cnt + df_summary['Under-count Count'], label='Over-count', color='#d62728')
    
    ax3.set_title('Detection Result Distribution per Sample')
    ax3.set_xlabel('Confidence Threshold')
    ax3.set_ylabel('Samples Count')
    ax3.legend(loc='upper right')

    plt.tight_layout()
    plt.savefig(os.path.join(OUTPUT_DIR, "confidence_performance_comparison.png"), dpi=300)
    plt.close()

    # 4. สร้างไฟล์ข้อความสรุปรายงาน
    best_acc_row = df_summary.loc[df_summary['Exact Accuracy (%)'].idxmax()]
    best_mae_row = df_summary.loc[df_summary['MAE (persons/img)'].idxmin()]

    report_text = f"""==================================================
PERSON DETECTION PERFORMANCE REPORT
==================================================
Total Tested Thresholds: {len(df_summary)}

Key Findings:
1. Highest Exact Accuracy: {best_acc_row['Exact Accuracy (%)']}% at Threshold {best_acc_row['Confidence Threshold']}
2. Lowest MAE Error: {best_mae_row['MAE (persons/img)']} persons/image at Threshold {best_mae_row['Confidence Threshold']}

Trade-off Analysis:
- Lower Confidence (0.25): Reduces under-counting risk but increases over-counting (false positives).
- Higher Confidence (0.35): Reduces false positives but increases under-counting (missed detections).
- Optimal Choice: Selected based on minimizing overall MAE while keeping a balance between under and over counting.
==================================================
"""
    with open(os.path.join(OUTPUT_DIR, "summary_report.txt"), "w", encoding="utf-8") as f:
        f.write(report_text)

    print(f"\nProcessing complete! All files saved to folder: '{OUTPUT_DIR}'")