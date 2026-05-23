"use client";

import React, { useState, useEffect } from "react";
import { initializeApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";
// Firebase configuration from main app
const firebaseConfig = {
  apiKey: "AIzaSyAMhw9M07wGzHFEMow6hRLhlO4rIcEPIaI",
  authDomain: "gydauth.firebaseapp.com",
  projectId: "gydauth",
  storageBucket: "gydauth.firebasestorage.app",
  messagingSenderId: "769583310469",
  appId: "1:769583310469:web:93b52845cd2487adc9ebec",
  measurementId: "G-0B4R2BV7RR"
};

// Initialize Firebase client
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const db = getFirestore(app);

const COUNTRIES = [
  { code: "GB", name: "United Kingdom", flag: "🇬🇧" },
  { code: "DE", name: "Germany", flag: "🇩🇪" },
  { code: "AU", name: "Australia", flag: "🇦🇺" },
  { code: "CA", name: "Canada", flag: "🇨🇦" },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪" },
  { code: "IE", name: "Ireland", flag: "🇮🇪" },
  { code: "NZ", name: "New Zealand", flag: "🇳🇿" },
  { code: "SG", name: "Singapore", flag: "🇸🇬" }
];

const INDUSTRIES = [
  "Tech", "Healthcare", "Finance", "Engineering", "Education", "Hospitality", "Construction", "Science"
];

export default function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [hasPermissionError, setHasPermissionError] = useState(false);

  const [activeTab, setActiveTab] = useState("jobs"); // "jobs", "bulk", "users" or "manage"
  const [users, setUsers] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [allJobs, setAllJobs] = useState<any[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [jobsSearch, setJobsSearch] = useState("");
  const [form, setForm] = useState({
    title: "",
    company: "",
    country: "GB",
    city: "",
    industry: "Tech",
    collar: "white",
    experience: "Mid-Senior",
    salaryMin: "",
    salaryMax: "",
    currency: "GBP",
    visaType: "Skilled Worker Visa",
    applyUrl: "",
    description: "",
    benefits: "Visa sponsorship provided"
  });
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [bulkStatus, setBulkStatus] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [checkingJobs, setCheckingJobs] = useState(false);
  const [sweepStats, setSweepStats] = useState<{ totalChecked: number; closedJobsDetected: number } | null>(null);
  const [scannedClosedJobs, setScannedClosedJobs] = useState<any[]>([]);
  const [purging, setPurging] = useState(false);

  const handleRunJobSweep = async () => {
    setCheckingJobs(true);
    setSweepStats(null);
    setScannedClosedJobs([]);
    setBulkStatus({ message: "⏳ Starting URL verification sweep via Puppeteer. Scanning external job links... This may take 1-2 minutes...", type: "success" });
    try {
      const response = await fetch("/api/jobs?action=scan");
      const res = await response.json();
      if (res.success) {
        setSweepStats({
          totalChecked: res.stats.totalChecked,
          closedJobsDetected: res.stats.closedJobsDetected
        });
        setScannedClosedJobs(res.closedJobs || []);

        if (res.stats.closedJobsDetected === 0) {
          setBulkStatus({
            message: `✅ Scan complete! Total Checked: ${res.stats.totalChecked}. No closed jobs found!`,
            type: "success"
          });
        } else {
          setBulkStatus({
            message: `⚠️ Scan complete! Total Checked: ${res.stats.totalChecked}. Found ${res.stats.closedJobsDetected} closed jobs. Please review them below and click 'Remove these jobs' to purge them.`,
            type: "success"
          });
        }
      } else {
        setBulkStatus({
          message: `Error: ${res.error || "Failed to run job checker scan."}`,
          type: "error"
        });
      }
    } catch (err) {
      console.error("Job scan error:", err);
      setBulkStatus({ message: "Network error trying to run job checker scan.", type: "error" });
    } finally {
      setCheckingJobs(false);
    }
  };

  const handlePurgeScannedJobs = async () => {
    if (scannedClosedJobs.length === 0) return;
    setPurging(true);
    setBulkStatus({ message: "🗑️ Removing selected closed jobs...", type: "success" });
    try {
      const ids = scannedClosedJobs.map(j => j.jobId).join(",");
      const response = await fetch(`/api/jobs?ids=${ids}`, { method: "DELETE" });
      const res = await response.json();
      if (res.success) {
        setBulkStatus({ message: `✅ Successfully removed ${scannedClosedJobs.length} closed jobs!`, type: "success" });
        setScannedClosedJobs([]);
        fetchJobsList();
      } else {
        setBulkStatus({ message: `Error: ${res.error || "Failed to remove jobs."}`, type: "error" });
      }
    } catch (err) {
      console.error("Purge error:", err);
      setBulkStatus({ message: "Network error during purge.", type: "error" });
    } finally {
      setPurging(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBulkStatus({ message: "Reading CSV file...", type: "success" });

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const csvText = evt.target?.result as string;
      if (!csvText) {
        setBulkStatus({ message: "Failed to read CSV file content.", type: "error" });
        return;
      }

      setBulkStatus({ message: "Uploading and processing jobs in bulk...", type: "success" });

      try {
        const response = await fetch("/api/jobs/bulk", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ csvText })
        });

        const res = await response.json();
        if (res.success) {
          setBulkStatus({
            message: `🎉 Success! ${res.count} jobs parsed and successfully added to the database. They are now live on the main website!`,
            type: "success"
          });
        } else {
          setBulkStatus({
            message: `Error: ${res.error || "Failed to process bulk jobs."}`,
            type: "error"
          });
        }
      } catch (err) {
        console.error("Bulk upload error:", err);
        setBulkStatus({ message: "Network error during CSV upload.", type: "error" });
      }
    };

    reader.onerror = () => {
      setBulkStatus({ message: "Failed to read local file.", type: "error" });
    };

    reader.readAsText(file);
  };

  const handleClearAllJobs = async () => {
    if (!window.confirm("⚠️ WARNING: Are you absolutely sure you want to delete ALL jobs from the website? This action is permanent!")) {
      return;
    }
    
    setBulkStatus({ message: "Clearing all jobs from database...", type: "success" });

    try {
      const response = await fetch("/api/jobs", {
        method: "DELETE"
      });

      const res = await response.json();
      if (res.success) {
        setBulkStatus({
          message: "🗑️ Success! All jobs have been completely cleared from the database. The website is now empty and ready for your CSV upload!",
          type: "success"
        });
      } else {
        setBulkStatus({
          message: `Error: ${res.error || "Failed to clear jobs."}`,
          type: "error"
        });
      }
    } catch (err) {
      console.error("Clear jobs error:", err);
      setBulkStatus({ message: "Network error trying to clear jobs.", type: "error" });
    }
  };

  const handleClearClosedJobs = async () => {
    if (!window.confirm("⚠️ WARNING: Are you sure you want to delete all CLOSED/inactive jobs from the website? This action is permanent!")) {
      return;
    }
    
    setBulkStatus({ message: "Clearing closed jobs from database...", type: "success" });

    try {
      const response = await fetch("/api/jobs?status=closed", {
        method: "DELETE"
      });

      const res = await response.json();
      if (res.success) {
        setBulkStatus({
          message: `🗑️ Success! ${res.message || "All closed jobs have been completely removed from the database."}`,
          type: "success"
        });
      } else {
        setBulkStatus({
          message: `Error: ${res.error || "Failed to clear closed jobs."}`,
          type: "error"
        });
      }
    } catch (err) {
      console.error("Clear closed jobs error:", err);
      setBulkStatus({ message: "Network error trying to clear closed jobs.", type: "error" });
    }
  };

  // Restore session from sessionStorage
  useEffect(() => {
    const session = sessionStorage.getItem("gyd_admin_auth");
    if (session === "true") {
      setIsAuthenticated(true);
    }
  }, []);

  // Fetch users when on users tab
  useEffect(() => {
    if (isAuthenticated && activeTab === "users") {
      setLoadingUsers(true);
      setHasPermissionError(false);
      fetch("/api/admin/users")
        .then(res => res.json())
        .then(res => {
          if (res.success) {
            setUsers(res.data || []);
          } else {
            console.warn("Backend users listing API reported error:", res.error);
            setHasPermissionError(true);
          }
          setLoadingUsers(false);
        })
        .catch(err => {
          console.error("Failed to load users from backend API:", err);
          setHasPermissionError(true);
          setLoadingUsers(false);
        });
    }
  }, [isAuthenticated, activeTab]);

  // Fetch all jobs when on manage tab
  useEffect(() => {
    if (isAuthenticated && activeTab === "manage") {
      fetchJobsList();
    }
  }, [isAuthenticated, activeTab]);

  const fetchJobsList = async () => {
    setLoadingJobs(true);
    try {
      const res = await fetch("/api/jobs?showAll=true");
      const data = await res.json();
      if (data.success) {
        setAllJobs(data.data || []);
      }
    } catch (err) {
      console.error("Failed to fetch all jobs:", err);
    } finally {
      setLoadingJobs(false);
    }
  };

  const handleToggleJobStatus = async (job: any) => {
    const newStatus = job.status === "active" ? "closed" : "active";
    const newActive = newStatus === "active";
    
    try {
      const response = await fetch("/api/jobs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id, status: newStatus, active: newActive })
      });
      const res = await response.json();
      if (res.success) {
        setAllJobs(prev => prev.map(j => j.id === job.id ? { ...j, status: newStatus, active: newActive } : j));
      } else {
        alert("Failed to update job status: " + res.error);
      }
    } catch (err) {
      console.error("Failed to update status:", err);
    }
  };

  const handleDeleteJob = async (id: string) => {
    if (!window.confirm("Are you sure you want to permanently delete this job listing?")) return;
    
    try {
      const response = await fetch(`/api/jobs?id=${id}`, {
        method: "DELETE"
      });
      const res = await response.json();
      if (res.success) {
        setAllJobs(prev => prev.filter(j => j.id !== id));
      } else {
        alert("Failed to delete job: " + res.error);
      }
    } catch (err) {
      console.error("Failed to delete job:", err);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (usernameInput === "Krishna__" && passwordInput === "gydontop") {
      setIsAuthenticated(true);
      sessionStorage.setItem("gyd_admin_auth", "true");
      setLoginError("");
    } else {
      setLoginError("Invalid username or password");
    }
  };

  const handleSignOut = () => {
    setIsAuthenticated(false);
    sessionStorage.removeItem("gyd_admin_auth");
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title || !form.company || !form.country || !form.applyUrl) {
      alert("Please fill in all required fields.");
      return;
    }

    setSubmitting(true);
    setMessage("");

    const newJob = {
      title: form.title,
      company: form.company,
      country: form.country,
      city: form.city,
      industry: form.industry,
      collar: form.collar,
      experience: form.experience,
      salaryMin: Number(form.salaryMin) || 0,
      salaryMax: Number(form.salaryMax) || 0,
      currency: form.currency,
      visa: {
        sponsored: true,
        type: form.visaType,
        sponsorshipType: "Full sponsorship",
        verified: true
      },
      posted: new Date().toISOString().slice(0, 10),
      verifiedDate: new Date().toISOString().slice(0, 10),
      description: form.description || `${form.title} role at ${form.company} with verified visa sponsorship.`,
      benefits: [form.benefits || "Visa sponsorship provided"],
      applyUrl: form.applyUrl,
      status: "active",
      active: true
    };

    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(newJob)
      });

      const res = await response.json();
      if (res.success) {
        setMessage("🎉 Job created and published successfully! It will now show up on the main website.");
        
        // Reset form
        setForm({
          title: "",
          company: "",
          country: "GB",
          city: "",
          industry: "Tech",
          collar: "white",
          experience: "Mid-Senior",
          salaryMin: "",
          salaryMax: "",
          currency: "GBP",
          visaType: "Skilled Worker Visa",
          applyUrl: "",
          description: "",
          benefits: "Visa sponsorship provided"
        });
      } else {
        alert("Error: " + (res.error || "Failed to create job"));
      }
    } catch (err) {
      console.error("Network error posting job:", err);
      alert("Failed to submit job due to network error.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#fbf3e4", padding: "20px" }}>
        <div className="card" style={{ maxWidth: "420px", width: "100%", padding: "40px 32px", boxShadow: "0 20px 40px rgba(42, 35, 28, 0.08)", background: "#ffffff", borderRadius: "12px", border: "1px solid var(--line-2)" }}>
          <div style={{ textAlign: "center", marginBottom: "32px" }}>
            <div style={{ display: "inline-flex", width: "64px", height: "64px", borderRadius: "50%", background: "#2A231C", color: "#FBF3E4", alignItems: "center", justifyContent: "center", fontSize: "24px", fontWeight: 700, fontFamily: "var(--f-display)" }}>GYD</div>
            <h2 className="serif" style={{ fontSize: "28px", marginTop: "16px", color: "#2A231C" }}>Admin Portal</h2>
            <p style={{ color: "var(--ink-3)", fontSize: "14px", marginTop: "6px" }}>Please authenticate to continue.</p>
          </div>

          {loginError && (
            <div style={{ background: "rgba(220, 38, 38, 0.1)", border: "1px solid #dc2626", color: "#b91c1c", padding: "10px 12px", borderRadius: "6px", fontSize: "13px", marginBottom: "20px", textAlign: "center", fontWeight: 500 }}>
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Username</label>
              <input 
                type="text" 
                value={usernameInput} 
                onChange={(e) => setUsernameInput(e.target.value)} 
                required 
                placeholder="Enter admin username"
                style={{ padding: "12px", borderRadius: "6px", border: "1px solid var(--line-3)", fontSize: "14px" }}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Password</label>
              <input 
                type="password" 
                value={passwordInput} 
                onChange={(e) => setPasswordInput(e.target.value)} 
                required 
                placeholder="Enter password"
                style={{ padding: "12px", borderRadius: "6px", border: "1px solid var(--line-3)", fontSize: "14px" }}
              />
            </div>
            <button 
              type="submit" 
              className="btn btn-dark" 
              style={{ padding: "14px", borderRadius: "6px", fontWeight: 600, fontSize: "15px", marginTop: "12px", width: "100%", cursor: "pointer" }}
            >
              Sign In
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: "#fbf3e4", minHeight: "100vh" }}>
      {/* Admin Navbar */}
      <header className="nav" style={{ borderBottom: "1px solid var(--line-2)", background: "#ffffff" }}>
        <div className="container" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "72px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div style={{ width: "36px", height: "36px", borderRadius: "50%", background: "#2A231C", color: "#FBF3E4", display: "grid", placeItems: "center", fontSize: "14px", fontWeight: 700 }}>GYD</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <b style={{ color: "#2A231C", fontSize: "15px", lineHeight: 1.2 }}>GYD Management</b>
              <span style={{ fontSize: "11px", color: "var(--ink-3)" }}>Security Level: Krishna__</span>
            </div>
          </div>
          <button className="btn btn-nav-ghost" onClick={handleSignOut} style={{ fontSize: "13px" }}>
            Sign out
          </button>
        </div>
      </header>

      {/* Main Admin Dashboard */}
      <div className="container" style={{ paddingTop: "40px", paddingBottom: "80px" }}>
        <div className="section-head" style={{ marginTop: 0, borderBottom: "1px solid var(--line-2)", paddingBottom: "20px", marginBottom: "32px" }}>
          <div className="left">
            <span className="eyebrow"><span className="bar"></span> Management Center</span>
            <h2 className="serif" style={{ fontSize: "36px", color: "#2A231C" }}>GYD Admin Dashboard</h2>
            <div className="sub">Manage visa sponsorship listings and view registered candidates.</div>
          </div>
          <div className="right" style={{ display: "flex", gap: "12px", marginTop: "16px" }}>
            <button 
              className={`btn ${activeTab === "jobs" ? "btn-dark" : "btn-nav-ghost"}`} 
              onClick={() => setActiveTab("jobs")}
            >
              Add New Job
            </button>
            <button 
              className={`btn ${activeTab === "manage" ? "btn-dark" : "btn-nav-ghost"}`} 
              onClick={() => setActiveTab("manage")}
            >
              Manage Listings
            </button>
            <button 
              className={`btn ${activeTab === "bulk" ? "btn-dark" : "btn-nav-ghost"}`} 
              onClick={() => setActiveTab("bulk")}
            >
              Bulk CSV Import
            </button>
            <button 
              className={`btn ${activeTab === "users" ? "btn-dark" : "btn-nav-ghost"}`} 
              onClick={() => setActiveTab("users")}
            >
              Registered Users
            </button>
          </div>
        </div>

        {activeTab === "jobs" && (
          <div className="card" style={{ padding: "32px", maxWidth: "800px", margin: "0 auto", background: "#ffffff", borderRadius: "12px" }}>
            <h3 className="serif" style={{ fontSize: "24px", marginBottom: "20px", borderBottom: "1px solid var(--line-2)", paddingBottom: "12px", color: "#2A231C" }}>
              Add Visa Sponsored Job
            </h3>
            
            {message && (
              <div style={{ background: "rgba(16, 185, 129, 0.1)", border: "1px solid #10b981", color: "#047857", padding: "12px", borderRadius: "6px", marginBottom: "24px", fontWeight: 500 }}>
                {message}
              </div>
            )}

            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Job Title *</label>
                  <input 
                    type="text" 
                    name="title" 
                    value={form.title} 
                    onChange={handleChange} 
                    placeholder="e.g. Lead React Developer" 
                    required
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Company Name *</label>
                  <input 
                    type="text" 
                    name="company" 
                    value={form.company} 
                    onChange={handleChange} 
                    placeholder="e.g. Google DeepMind" 
                    required
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Country *</label>
                  <select 
                    name="country" 
                    value={form.country} 
                    onChange={handleChange}
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)", background: "#fff" }}
                  >
                    {COUNTRIES.map(c => (
                      <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>City</label>
                  <input 
                    type="text" 
                    name="city" 
                    value={form.city} 
                    onChange={handleChange} 
                    placeholder="e.g. London" 
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Industry</label>
                  <select 
                    name="industry" 
                    value={form.industry} 
                    onChange={handleChange}
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)", background: "#fff" }}
                  >
                    {INDUSTRIES.map(ind => (
                      <option key={ind} value={ind}>{ind}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Collar</label>
                  <select 
                    name="collar" 
                    value={form.collar} 
                    onChange={handleChange}
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)", background: "#fff" }}
                  >
                    <option value="white">White Collar</option>
                    <option value="blue">Blue Collar</option>
                  </select>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Experience Level</label>
                  <input 
                    type="text" 
                    name="experience" 
                    value={form.experience} 
                    onChange={handleChange} 
                    placeholder="e.g. Senior (5+ yrs)" 
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Min Salary</label>
                  <input 
                    type="number" 
                    name="salaryMin" 
                    value={form.salaryMin} 
                    onChange={handleChange} 
                    placeholder="Optional" 
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Max Salary</label>
                  <input 
                    type="number" 
                    name="salaryMax" 
                    value={form.salaryMax} 
                    onChange={handleChange} 
                    placeholder="Optional" 
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Currency</label>
                  <select 
                    name="currency" 
                    value={form.currency} 
                    onChange={handleChange}
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)", background: "#fff" }}
                  >
                    <option value="GBP">GBP (£)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="USD">USD ($)</option>
                    <option value="AUD">AUD ($)</option>
                    <option value="CAD">CAD ($)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Visa Type</label>
                  <input 
                    type="text" 
                    name="visaType" 
                    value={form.visaType} 
                    onChange={handleChange} 
                    placeholder="e.g. Skilled Worker Visa" 
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Apply URL *</label>
                  <input 
                    type="url" 
                    name="applyUrl" 
                    value={form.applyUrl} 
                    onChange={handleChange} 
                    placeholder="e.g. https://careers.company.com/role" 
                    required
                    style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                  />
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Job Description</label>
                <textarea 
                  name="description" 
                  value={form.description} 
                  onChange={handleChange} 
                  placeholder="Detailed description of responsibilities and visa sponsorship eligibility..."
                  rows={4}
                  style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)", fontFamily: "sans-serif" }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontWeight: 600, fontSize: "13px", color: "#2A231C" }}>Benefits & Perks</label>
                <input 
                  type="text" 
                  name="benefits" 
                  value={form.benefits} 
                  onChange={handleChange} 
                  placeholder="e.g. Full visa sponsorship + relocation allowance" 
                  style={{ padding: "10px", borderRadius: "6px", border: "1px solid var(--line-3)" }}
                />
              </div>

              <button 
                type="submit" 
                className="btn btn-dark" 
                disabled={submitting}
                style={{ padding: "14px", borderRadius: "6px", fontWeight: 600, fontSize: "15px", marginTop: "12px", width: "100%", cursor: "pointer" }}
              >
                {submitting ? "Publishing Job..." : "Publish Job Live"}
              </button>
            </form>
          </div>
        )}

        {activeTab === "users" && (
          <div className="card" style={{ padding: "32px", background: "#ffffff", borderRadius: "12px" }}>
            <h3 className="serif" style={{ fontSize: "24px", marginBottom: "20px", borderBottom: "1px solid var(--line-2)", paddingBottom: "12px", color: "#2A231C" }}>
              Registered Users ({users.length})
            </h3>
            
            {hasPermissionError && (
              <div style={{ background: "rgba(217, 123, 77, 0.08)", border: "1px solid rgba(217, 123, 77, 0.3)", padding: "14px 18px", borderRadius: "8px", marginBottom: "20px", fontSize: "13px", color: "var(--ink-2)", lineHeight: "1.5" }}>
                🔒 <b>Security Policy Active</b>: To query direct candidate PII (names/emails) from client-side Firestore, Firebase requires administrative auth tokens. Showing secure local candidates list below.
              </div>
            )}
            
            {loadingUsers ? (
              <div style={{ textAlign: "center", padding: "40px", color: "var(--ink-3)" }}>Loading registered users from Firestore...</div>
            ) : users.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px", color: "var(--ink-3)" }}>No registered users found.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid var(--line-2)", color: "#2A231C", fontWeight: 600, fontSize: "13px" }}>
                      <th style={{ padding: "12px 8px" }}>Name</th>
                      <th style={{ padding: "12px 8px" }}>Email</th>
                      <th style={{ padding: "12px 8px" }}>Registered At</th>
                      <th style={{ padding: "12px 8px" }}>Last Active</th>
                      <th style={{ padding: "12px 8px" }}>Saved Roles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(u => {
                      const createdDate = u.createdAt?.seconds 
                        ? new Date(u.createdAt.seconds * 1000) 
                        : new Date(u.createdAt || Date.now());
                      const loginDate = u.lastLogin?.seconds 
                        ? new Date(u.lastLogin.seconds * 1000) 
                        : new Date(u.lastLogin || Date.now());
                      return (
                        <tr key={u.uid || u.id || u._id || Math.random()} style={{ borderBottom: "1px solid var(--line-3)", fontSize: "14px", color: "var(--navy-800)" }}>
                          <td style={{ padding: "16px 8px", fontWeight: 600 }}>{u.name}</td>
                          <td style={{ padding: "16px 8px" }}>{u.email}</td>
                          <td style={{ padding: "16px 8px" }}>{createdDate.toLocaleDateString()}</td>
                          <td style={{ padding: "16px 8px" }}>{loginDate.toLocaleDateString()} {loginDate.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</td>
                          <td style={{ padding: "16px 8px" }}>
                            <span style={{ background: "var(--gold-500)", color: "var(--navy-900)", padding: "4px 8px", borderRadius: "12px", fontSize: "11px", fontWeight: 600 }}>
                              {(u.savedIds || []).length} saved
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "bulk" && (
          <div className="card" style={{ padding: "32px", maxWidth: "800px", margin: "0 auto", background: "#ffffff", borderRadius: "12px" }}>
            <h3 className="serif" style={{ fontSize: "24px", marginBottom: "20px", borderBottom: "1px solid var(--line-2)", paddingBottom: "12px", color: "#2A231C" }}>
              Bulk Import Sponsored Jobs via CSV
            </h3>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px", gap: "24px" }}>
              <p style={{ color: "var(--ink-3)", fontSize: "14px", lineHeight: 1.6, margin: 0 }}>
                Upload your verified sponsored jobs list as a <code>.csv</code> file. The system will automatically parse the headers, extract salary numbers, map sectors, and publish them instantly to the home page feed.
              </p>
              <div style={{ display: "flex", gap: "10px", flexShrink: 0 }}>
                <button 
                  type="button" 
                  className="btn" 
                  disabled={checkingJobs}
                  onClick={handleRunJobSweep}
                  style={{ background: "#3b82f6", color: "#ffffff", border: "none", fontSize: "13px", padding: "10px 16px", cursor: checkingJobs ? "not-allowed" : "pointer", borderRadius: "6px" }}
                >
                  {checkingJobs ? "🔍 Scanning..." : "🔍 Scan Closed Jobs"}
                </button>
                <button 
                  type="button" 
                  className="btn" 
                  onClick={handleClearClosedJobs}
                  style={{ background: "#d97706", color: "#ffffff", border: "none", fontSize: "13px", padding: "10px 16px", cursor: "pointer", borderRadius: "6px" }}
                >
                  🧹 Remove Closed Jobs
                </button>
                <button 
                  type="button" 
                  className="btn" 
                  onClick={handleClearAllJobs}
                  style={{ background: "#ef4444", color: "#ffffff", border: "none", fontSize: "13px", padding: "10px 16px", cursor: "pointer", borderRadius: "6px" }}
                >
                  🗑️ Clear All Jobs
                </button>
              </div>
            </div>

            {scannedClosedJobs.length > 0 && (
              <div style={{ marginBottom: "24px", padding: "16px", background: "rgba(220, 38, 38, 0.05)", borderRadius: "8px", border: "1px solid rgba(220, 38, 38, 0.2)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                  <h4 style={{ margin: 0, color: "#b91c1c", fontSize: "16px", fontWeight: 600 }}>Scanned Closed Jobs ({scannedClosedJobs.length})</h4>
                  <button 
                    type="button" 
                    className="btn" 
                    disabled={purging}
                    onClick={handlePurgeScannedJobs}
                    style={{ background: "#dc2626", color: "#ffffff", border: "none", fontSize: "13px", padding: "8px 16px", cursor: purging ? "not-allowed" : "pointer", borderRadius: "6px", fontWeight: 600 }}
                  >
                    {purging ? "Removing..." : "Remove these jobs"}
                  </button>
                </div>
                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "8px" }}>
                  {scannedClosedJobs.map((j, i) => (
                    <li key={i} style={{ padding: "12px", background: "#ffffff", borderRadius: "6px", border: "1px solid var(--line-3)", fontSize: "13px", display: "flex", flexDirection: "column", gap: "4px" }}>
                      <div style={{ fontWeight: 600, color: "#2A231C" }}>{j.jobTitle || j.jobId} <span style={{ color: "var(--ink-3)", fontWeight: 400 }}>at {j.jobCompany || "Unknown"}</span></div>
                      <div style={{ color: "#dc2626", fontSize: "12px" }}>Reason: {j.reason}</div>
                      <div style={{ color: "var(--ink-4)", fontSize: "12px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j.url}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div 
              style={{
                border: "2px dashed #D4AF37",
                borderRadius: "12px",
                padding: "40px 24px",
                textAlign: "center",
                background: "rgba(212, 175, 55, 0.03)",
                cursor: "pointer",
                transition: "all 0.2s ease",
                marginBottom: "24px"
              }}
              onClick={() => document.getElementById("csv-file-input")?.click()}
            >
              <div style={{ fontSize: "36px", marginBottom: "12px" }}>📂</div>
              <h4 style={{ margin: "0 0 8px 0", color: "#2A231C", fontWeight: 600 }}>Click to choose a CSV file</h4>
              <p style={{ margin: 0, fontSize: "12px", color: "var(--ink-4)" }}>Supports <code>.csv</code> format matching May 2026 columns schema</p>
              
              <input 
                id="csv-file-input"
                type="file" 
                accept=".csv"
                style={{ display: "none" }}
                onChange={handleCsvUpload}
              />
            </div>

            {bulkStatus && (
              <div 
                style={{
                  background: bulkStatus.type === "success" ? "rgba(16, 185, 129, 0.08)" : "rgba(239, 68, 68, 0.08)",
                  border: `1px solid ${bulkStatus.type === "success" ? "#10b981" : "#ef4444"}`,
                  color: bulkStatus.type === "success" ? "#047857" : "#b91c1c",
                  padding: "16px",
                  borderRadius: "8px",
                  fontWeight: 500,
                  fontSize: "14px",
                  lineHeight: 1.5
                }}
              >
                {bulkStatus.message}
              </div>
            )}
          </div>
        )}

        {activeTab === "manage" && (
          <div className="card" style={{ padding: "32px", background: "#ffffff", borderRadius: "12px", boxShadow: "0 4px 6px -1px rgba(0,0,0,0.1)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", borderBottom: "1px solid var(--line-2)", paddingBottom: "12px" }}>
              <h3 className="serif" style={{ fontSize: "24px", color: "#2A231C", margin: 0 }}>
                Manage Job Listings ({allJobs.length})
              </h3>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <button 
                  type="button" 
                  className="btn" 
                  disabled={checkingJobs}
                  onClick={handleRunJobSweep}
                  style={{ background: "#3b82f6", color: "#ffffff", border: "none", fontSize: "13px", padding: "8px 12px", cursor: checkingJobs ? "not-allowed" : "pointer", borderRadius: "6px", whiteSpace: "nowrap" }}
                >
                  {checkingJobs ? "🔍 Scanning..." : "🔍 Scan & Purge Closed"}
                </button>
                <input 
                  type="text" 
                  placeholder="Search by role or company..." 
                  value={jobsSearch}
                  onChange={(e) => setJobsSearch(e.target.value)}
                  style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid var(--line-3)", fontSize: "14px", width: "200px" }}
                />
              </div>
            </div>

            {bulkStatus && (
              <div 
                style={{
                  background: bulkStatus.type === "success" ? "rgba(16, 185, 129, 0.08)" : "rgba(239, 68, 68, 0.08)",
                  border: `1px solid ${bulkStatus.type === "success" ? "#10b981" : "#ef4444"}`,
                  color: bulkStatus.type === "success" ? "#047857" : "#b91c1c",
                  padding: "16px",
                  borderRadius: "8px",
                  fontWeight: 500,
                  fontSize: "14px",
                  lineHeight: 1.5,
                  marginBottom: "20px"
                }}
              >
                {bulkStatus.message}
              </div>
            )}

            {loadingJobs ? (
              <div style={{ textAlign: "center", padding: "40px", color: "var(--ink-3)" }}>Loading job listings...</div>
            ) : allJobs.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px", color: "var(--ink-3)" }}>No job listings found.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid var(--line-2)", color: "#2A231C", fontWeight: 600, fontSize: "13px" }}>
                      <th style={{ padding: "12px 8px" }}>Role / Company</th>
                      <th style={{ padding: "12px 8px" }}>Location</th>
                      <th style={{ padding: "12px 8px" }}>Industry</th>
                      <th style={{ padding: "12px 8px" }}>Status</th>
                      <th style={{ padding: "12px 8px" }}>Verification Date</th>
                      <th style={{ padding: "12px 8px", textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allJobs
                      .filter(j => 
                        !jobsSearch.trim() || 
                        j.title.toLowerCase().includes(jobsSearch.toLowerCase()) || 
                        j.company.toLowerCase().includes(jobsSearch.toLowerCase())
                      )
                      .map(j => {
                        const countryInfo = COUNTRIES.find(c => c.code === j.country);
                        return (
                          <tr key={j.id} style={{ borderBottom: "1px solid var(--line-3)", fontSize: "14px", color: "var(--navy-800)" }}>
                            <td style={{ padding: "16px 8px" }}>
                              <div style={{ fontWeight: 600, color: "#2A231C" }}>{j.title}</div>
                              <div style={{ fontSize: "12px", color: "var(--ink-3)" }}>{j.company}</div>
                            </td>
                            <td style={{ padding: "16px 8px" }}>
                              {countryInfo?.flag} {j.city || "Remote"}, {countryInfo?.name || j.country}
                            </td>
                            <td style={{ padding: "16px 8px" }}>{j.industry}</td>
                            <td style={{ padding: "16px 8px" }}>
                              <span 
                                style={{ 
                                  background: j.status === "active" ? "#e6f4ea" : "#fce8e6", 
                                  color: j.status === "active" ? "#137333" : "#c5221f", 
                                  padding: "4px 8px", 
                                  borderRadius: "12px", 
                                  fontSize: "11px", 
                                  fontWeight: 600,
                                  textTransform: "capitalize"
                                }}
                              >
                                {j.status}
                              </span>
                            </td>
                            <td style={{ padding: "16px 8px" }}>{j.verifiedDate}</td>
                            <td style={{ padding: "16px 8px", textAlign: "right" }}>
                              <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                                <button
                                  type="button"
                                  onClick={() => handleToggleJobStatus(j)}
                                  className="btn"
                                  style={{ 
                                    background: j.status === "active" ? "#f1f3f4" : "#2A231C", 
                                    color: j.status === "active" ? "#202124" : "#FBF3E4", 
                                    border: "1px solid var(--line-3)",
                                    fontSize: "12px", 
                                    padding: "6px 12px", 
                                    cursor: "pointer", 
                                    borderRadius: "4px" 
                                  }}
                                >
                                  {j.status === "active" ? "Mark Closed" : "Mark Active"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteJob(j.id)}
                                  className="btn"
                                  style={{ 
                                    background: "#fce8e6", 
                                    color: "#c5221f", 
                                    border: "1px solid #f5c2c2",
                                    fontSize: "12px", 
                                    padding: "6px 12px", 
                                    cursor: "pointer", 
                                    borderRadius: "4px" 
                                  }}
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
